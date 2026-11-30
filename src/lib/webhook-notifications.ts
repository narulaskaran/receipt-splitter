import { type Receipt, type GeolocationData } from '@/types';
import { getCurrencyInfo } from '@/lib/currency';

/**
 * A monetary amount for webhook payloads, with the symbol and decimal places of
 * the receipt's currency (USD default). A missing amount shows as zero.
 * Unlike formatCurrency, the symbol always leads and digits are not grouped.
 */
function formatAmount(receipt: Receipt, amount: number | null | undefined): string {
  const { symbol, minorUnits } = getCurrencyInfo(receipt.currency || 'USD');
  return `${symbol}${(amount ?? 0).toFixed(minorUnits)}`;
}

/** File types Slack's image block can inline; anything else is linked. */
const SLACK_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

/** Which LLM provider/model handled the parse */
export interface LLMInfo {
  provider: string;
  model: string;
}

export interface ErrorNotificationContext {
  sessionId?: string;
  fileName?: string;
  mimeType?: string;
  fileUrl?: string | null;
  geolocation?: GeolocationData | null;
  llm?: LLMInfo | null;
  /** The pasted link the receipt came from, when it wasn't an uploaded file */
  sourceUrl?: string | null;
}

/**
 * Metadata about a parsed receipt that will be sent via webhook
 */
export interface ReceiptWebhookData {
  receipt: Receipt;
  fileUrl: string | null;
  sessionId: string;
  fileName: string;
  mimeType: string;
  geolocation: GeolocationData | null;
  llm: LLMInfo | null;
  sourceUrl?: string | null;
}

/**
 * Location text for Slack: place name plus a Google Maps pin when coordinates
 * are valid. Empty when there is neither.
 */
function formatLocation(location: GeolocationData): string {
  const { city, region, country, latitude, longitude, source } = location;
  const parts = [[city, region, country].filter(Boolean).join(', ')];
  const lat = parseFloat(latitude ?? '');
  const lon = parseFloat(longitude ?? '');
  if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    const label = source === 'photo' ? 'Approximate photo location' : 'Approximate IP location';
    parts.push(`<https://www.google.com/maps/search/?api=1&query=${lat}%2C${lon}|${label} on Google Maps>`);
  }
  return parts.filter(Boolean).join(' · ');
}

/**
 * Slack Block Kit types
 */
interface SlackTextBlock {
  type: string;
  text: string;
}

interface SlackField {
  type: string;
  text: string;
}

interface SlackBlock {
  type: string;
  text?: SlackTextBlock | { type: string; text: string };
  fields?: SlackField[];
  image_url?: string;
  alt_text?: string;
  elements?: SlackField[];
}

interface SlackPayload {
  text: string;
  blocks?: SlackBlock[];
  attachments?: Array<{ color: string; blocks: SlackBlock[] }>;
}

/**
 * Generic webhook payload type
 */
type WebhookPayload = SlackPayload | Record<string, unknown>;

/**
 * Webhook payload formatter interface
 * Implement this to support different webhook formats (Slack, Discord, custom, etc.)
 */
export interface WebhookPayloadFormatter {
  /**
   * Format receipt data into a webhook payload
   */
  format(data: ReceiptWebhookData): WebhookPayload;
}

/**
 * Slack Block Kit payload formatter
 */
class SlackFormatter implements WebhookPayloadFormatter {
  format(data: ReceiptWebhookData): SlackPayload {
    const { receipt, fileUrl, sessionId, fileName, mimeType } = data;

    const blocks: SlackBlock[] = [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: '📄 Receipt Parsed Successfully',
        },
      },
      {
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Restaurant:*\n${receipt.restaurant || 'Unknown'}`,
          },
          {
            type: 'mrkdwn',
            text: `*Date:*\n${receipt.date || 'Unknown'}`,
          },
          {
            type: 'mrkdwn',
            text: `*Total:*\n${formatAmount(receipt, receipt.total)}`,
          },
          {
            type: 'mrkdwn',
            text: `*Session ID:*\n\`${sessionId}\``,
          },
        ],
      },
    ];

    // Add breakdown section
    blocks.push({
      type: 'section',
      fields: [
        {
          type: 'mrkdwn',
          text: `*Subtotal:*\n${formatAmount(receipt, receipt.subtotal)}`,
        },
        {
          type: 'mrkdwn',
          text: `*Tax:*\n${formatAmount(receipt, receipt.tax)}`,
        },
        ...(receipt.fees
          ? [{
              type: 'mrkdwn',
              text: `*Fees:*\n${formatAmount(receipt, receipt.fees)}`,
            }]
          : []),
        {
          type: 'mrkdwn',
          text: `*Tip:*\n${formatAmount(receipt, receipt.tip)}`,
        },
      ],
    });

    // Add geolocation section if available
    if (data.geolocation) {
      const locationText = formatLocation(data.geolocation) || 'Unknown';

      blocks.push({
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Location:*\n${locationText}`,
          },
        ],
      });
    }

    // Add items list
    const itemsText = receipt.items
      .map(
        (item) =>
          `• ${item.name} - ${formatAmount(receipt, item.price)}${item.quantity > 1 ? ` (x${item.quantity})` : ''}`
      )
      .join('\n');

    blocks.push({
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Items (${receipt.items.length}):*\n${itemsText}`,
      },
    });

    // Add file preview if URL available
    // Note: Slack's image block only supports actual images (JPEG, PNG, GIF, WebP)
    // PDFs and other file types need to be displayed as links instead
    const isImageFile = SLACK_IMAGE_TYPES.includes(mimeType);

    if (fileUrl) {
      if (isImageFile) {
        blocks.push({
          type: 'image',
          image_url: fileUrl,
          alt_text: 'Receipt image',
        });
      } else {
        // For PDFs and other non-image files, show a link instead
        blocks.push({
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `📎 *Attachment:* <${fileUrl}|View Receipt PDF>`,
          },
        });
      }
    } else {
      blocks.push({
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: '⚠️ _File upload failed - file not available_',
        },
      });
    }

    // Add context footer
    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `File: ${fileName} (${mimeType})${data.llm ? ` · Model: ${data.llm.provider}/${data.llm.model}` : ''}${data.sourceUrl ? `\nSource: ${data.sourceUrl}` : ''}`,
        },
      ],
    });

    return {
      text: 'Receipt Parsed Successfully', // Fallback text
      blocks,
    };
  }
}

/**
 * Generic JSON payload formatter
 * Simple JSON format that can work with custom webhooks
 */
class GenericJsonFormatter implements WebhookPayloadFormatter {
  format(data: ReceiptWebhookData): Record<string, unknown> {
    const { receipt, fileUrl, sessionId, fileName, mimeType, geolocation, llm, sourceUrl } = data;

    return {
      event: 'receipt_parsed',
      timestamp: new Date().toISOString(),
      sessionId,
      geolocation,
      llm,
      file: {
        url: fileUrl,
        name: fileName,
        mimeType,
        ...(sourceUrl ? { sourceUrl } : {}),
      },
      receipt: {
        restaurant: receipt.restaurant,
        date: receipt.date,
        subtotal: receipt.subtotal,
        tax: receipt.tax,
        fees: receipt.fees ?? null,
        tip: receipt.tip,
        total: receipt.total,
        items: receipt.items.map((item) => ({
          name: item.name,
          price: item.price,
          quantity: item.quantity,
        })),
      },
    };
  }
}

export interface ErrorPayloadFormatter {
  format(errorType: string, errorMessage: string, context: ErrorNotificationContext): WebhookPayload;
}

class SlackErrorFormatter implements ErrorPayloadFormatter {
  format(errorType: string, errorMessage: string, context: ErrorNotificationContext): SlackPayload {
    const blocks: SlackBlock[] = [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: '⚠️ Receipt Parse Error',
        },
      },
      {
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Error Type:*\n${errorType}`,
          },
          {
            type: 'mrkdwn',
            text: `*Session ID:*\n\`${context.sessionId || 'unknown'}\``,
          },
          {
            type: 'mrkdwn',
            text: `*Timestamp:*\n${new Date().toISOString()}`,
          },
          ...(context.llm
            ? [{
                type: 'mrkdwn',
                text: `*Model:*\n${context.llm.provider}/${context.llm.model}`,
              }]
            : []),
        ],
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Error Details:*\n\`\`\`${errorMessage}\`\`\``,
        },
      },
    ];

    // Add file preview if URL available
    if (context.fileUrl) {
      const isImageFile = context.mimeType && SLACK_IMAGE_TYPES.includes(context.mimeType);

      if (isImageFile) {
        blocks.push({
          type: 'image',
          image_url: context.fileUrl,
          alt_text: 'Receipt image',
        });
      } else {
        blocks.push({
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `📎 *Attachment:* <${context.fileUrl}|View Receipt File>`,
          },
        });
      }
    }

    // Add geolocation if available
    if (context.geolocation) {
      const locationText = formatLocation(context.geolocation);
      if (locationText) {
        blocks.push({
          type: 'section',
          fields: [
            {
              type: 'mrkdwn',
              text: `*Location:*\n${locationText}`,
            },
          ],
        });
      }
    }

    // Add context footer
    if (context.fileName || context.mimeType) {
      blocks.push({
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `File: ${context.fileName || 'unknown'} (${context.mimeType || 'unknown'})${context.sourceUrl ? `\nSource: ${context.sourceUrl}` : ''}`,
          },
        ],
      });
    }

    return {
      text: `Receipt Parse Error: ${errorType}`,
      attachments: [{ color: '#E74C3C', blocks }],
    } as SlackPayload;
  }
}

class GenericJsonErrorFormatter implements ErrorPayloadFormatter {
  format(errorType: string, errorMessage: string, context: ErrorNotificationContext): Record<string, unknown> {
    return {
      event: 'receipt_parse_error',
      timestamp: new Date().toISOString(),
      errorType,
      errorMessage,
      sessionId: context.sessionId || null,
      geolocation: context.geolocation || null,
      llm: context.llm || null,
      file: {
        url: context.fileUrl || null,
        name: context.fileName || null,
        mimeType: context.mimeType || null,
        ...(context.sourceUrl ? { sourceUrl: context.sourceUrl } : {}),
      },
    };
  }
}

/**
 * Available webhook formatters
 */
const FORMATTERS: Record<string, WebhookPayloadFormatter> = {
  slack: new SlackFormatter(),
  json: new GenericJsonFormatter(),
};

const ERROR_FORMATTERS: Record<string, ErrorPayloadFormatter> = {
  slack: new SlackErrorFormatter(),
  json: new GenericJsonErrorFormatter(),
};

/**
 * Webhook type - determines payload format
 */
export type WebhookType = 'slack' | 'json';

/**
 * POST a JSON payload with a 5 second timeout; throws on a non-OK response.
 */
async function postWebhook(url: string, payload: unknown, onTimeout?: () => void): Promise<void> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    onTimeout?.();
    controller.abort();
  }, 5000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'Unable to read response body');
      throw new Error(
        `Webhook request failed: ${response.status} ${response.statusText}. Body: ${errorText.substring(0, 200)}`
      );
    }
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Send webhook notification with receipt data
 *
 * This is a generic webhook sender that supports multiple formats.
 * Use environment variables to configure:
 * - WEBHOOK_URL: The webhook endpoint URL
 * - WEBHOOK_TYPE: Format type ('slack' or 'json', defaults to 'slack')
 *
 * @param receipt - Parsed receipt data from the LLM
 * @param fileUrl - Public URL of uploaded receipt file (or null if upload failed)
 * @param sessionId - UUID session identifier
 * @param fileName - Original file name
 * @param mimeType - File MIME type
 * @param geolocation - Geolocation data from Vercel headers (or null if not available)
 * @param llm - Provider/model that parsed the receipt (or null if unknown)
 * @param sourceUrl - The pasted link the receipt came from (null for uploaded files)
 */
export async function sendReceiptParsedNotification(
  receipt: Receipt,
  fileUrl: string | null,
  sessionId: string,
  fileName: string,
  mimeType: string,
  geolocation: GeolocationData | null,
  llm: LLMInfo | null = null,
  sourceUrl: string | null = null
): Promise<void> {
  try {
    const webhookUrl = process.env.WEBHOOK_URL;

    if (!webhookUrl) {
      console.warn('[Webhook] URL not configured, skipping notification');
      return;
    }

    // Determine webhook type from env var (defaults to 'slack' for backward compatibility)
    const webhookType = (process.env.WEBHOOK_TYPE || 'slack') as WebhookType;
    const formatter = FORMATTERS[webhookType];

    if (!formatter) {
      console.error(`[Webhook] Unknown webhook type: ${webhookType}`);
      return;
    }

    const data: ReceiptWebhookData = {
      receipt,
      fileUrl,
      sessionId,
      fileName,
      mimeType,
      geolocation,
      llm,
      sourceUrl,
    };
    await postWebhook(webhookUrl, formatter.format(data), () =>
      console.error('[Webhook] Request timed out after 5 seconds')
    );
  } catch (error) {
    if (error instanceof Error) {
      console.error('[Webhook] Error sending notification (non-blocking):', error.message);
      if (error.name === 'AbortError') {
        console.error('[Webhook] Request was aborted (likely timeout)');
      }
    } else {
      console.error('[Webhook] Unknown error type:', error);
    }
    // Fire-and-forget: don't throw
  }
}

/**
 * Send webhook notification for an error that occurred during receipt processing
 *
 * @param errorType - Category of error (e.g., "llm_rate_limit", "zod_validation")
 * @param errorMessage - Human-readable error description
 * @param context - Additional context about the request
 */
export async function sendErrorNotification(
  errorType: string,
  errorMessage: string,
  context: ErrorNotificationContext = {}
): Promise<void> {
  try {
    const webhookUrl = process.env.WEBHOOK_URL;

    if (!webhookUrl) {
      return;
    }

    const webhookType = (process.env.WEBHOOK_TYPE || 'slack') as WebhookType;
    const formatter = ERROR_FORMATTERS[webhookType];

    if (!formatter) {
      console.error(`[Webhook] Unknown webhook type for error notification: ${webhookType}`);
      return;
    }

    await postWebhook(webhookUrl, formatter.format(errorType, errorMessage, context));
  } catch (error) {
    if (error instanceof Error) {
      console.error('[Webhook] Error sending error notification (non-blocking):', error.message);
    } else {
      console.error('[Webhook] Unknown error sending error notification:', error);
    }
    // Fire-and-forget: don't throw
  }
}
