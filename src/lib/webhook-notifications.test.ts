import { sendReceiptParsedNotification, sendErrorNotification } from './webhook-notifications';
import { type Receipt } from '@/types';

// Note: global.fetch is mocked in jest.setup.ts

describe('webhook-notifications', () => {
  beforeEach(() => {
    // Reset env vars for each test
    delete process.env.WEBHOOK_URL;
    delete process.env.WEBHOOK_TYPE;
    // Set default mock behavior for this test suite
    (global.fetch as jest.Mock).mockResolvedValue({ ok: true });
  });

  const mockReceipt: Receipt = {
    restaurant: 'Test Restaurant',
    date: '2026-01-10',
    subtotal: 20.0,
    tax: 2.0,
    tip: 3.0,
    total: 25.0,
    currency: 'USD',
    items: [
      { name: 'Burger', price: 10.0, quantity: 2 },
      { name: 'Fries', price: 5.0, quantity: 1 },
    ],
  };

  describe('sendReceiptParsedNotification', () => {
    describe('with Slack formatter (default)', () => {
      beforeEach(() => {
        process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';
      });

      it('sends webhook with Slack Block Kit format', async () => {
        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        expect(global.fetch).toHaveBeenCalledWith(
          'https://hooks.slack.com/test',
          expect.objectContaining({
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
          })
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        expect(callBody.text).toBe('Receipt Parsed Successfully');
        expect(callBody.blocks).toContainEqual(
          expect.objectContaining({
            type: 'header',
            text: expect.objectContaining({
              text: '📄 Receipt Parsed Successfully',
            }),
          })
        );

        // Verify image block exists
        expect(callBody.blocks).toContainEqual(
          expect.objectContaining({
            type: 'image',
            image_url: 'https://example.com/receipt.jpg',
          })
        );

        // Verify items are formatted correctly
        interface SlackBlock {
          text?: { text?: string };
        }
        const itemsBlock = callBody.blocks.find(
          (b: SlackBlock) => b.text?.text?.includes('Items')
        ) as SlackBlock & { text: { text: string } };
        expect(itemsBlock.text.text).toContain('Burger - $10.00 (x2)');
        expect(itemsBlock.text.text).toContain('Fries - $5.00');
      });

      it('handles missing file URL gracefully', async () => {
        await sendReceiptParsedNotification(
          mockReceipt,
          null, // No file URL
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        // Should have warning section instead of image
        expect(callBody.blocks).toContainEqual(
          expect.objectContaining({
            type: 'section',
            text: expect.objectContaining({
              text: expect.stringContaining('File upload failed'),
            }),
          })
        );
      });

      it('shows link instead of image block for PDF files', async () => {
        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.pdf',
          'test-session-id',
          'receipt.pdf',
          'application/pdf',
          null
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        // Should NOT have an image block for PDFs
        expect(callBody.blocks).not.toContainEqual(
          expect.objectContaining({
            type: 'image',
          })
        );

        // Should have a section block with link to the PDF
        expect(callBody.blocks).toContainEqual(
          expect.objectContaining({
            type: 'section',
            text: expect.objectContaining({
              type: 'mrkdwn',
              text: expect.stringContaining('View Receipt PDF'),
            }),
          })
        );
      });

      it('includes all receipt fields in Slack format', async () => {
        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        const bodyString = JSON.stringify(callBody);
        expect(bodyString).toContain('Test Restaurant');
        expect(bodyString).toContain('2026-01-10');
        expect(bodyString).toContain('$25.00'); // Total
        expect(bodyString).toContain('$20.00'); // Subtotal
        expect(bodyString).toContain('$2.00'); // Tax
        expect(bodyString).toContain('$3.00'); // Tip
        expect(bodyString).toContain('test-session-id');
        expect(bodyString).not.toContain('Fees');
      });

      it('shows the LLM provider and model in the Slack footer', async () => {
        await sendReceiptParsedNotification(
          mockReceipt,
          null,
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null,
          { provider: 'anthropic', model: 'claude-haiku-4-5-20251001' }
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );
        const footer = callBody.blocks.find((b: { type: string }) => b.type === 'context');
        expect(footer.elements[0].text).toBe(
          'File: receipt.jpg (image/jpeg) · Model: anthropic/claude-haiku-4-5-20251001'
        );
      });

      it('includes fees in Slack format when present', async () => {
        await sendReceiptParsedNotification(
          { ...mockReceipt, fees: 0.75, total: 25.75 },
          null,
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        const bodyString = (global.fetch as jest.Mock).mock.calls[0][1].body;
        expect(bodyString).toContain('*Fees:*\\n$0.75');
      });
    });

    describe('with JSON formatter', () => {
      beforeEach(() => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';
        process.env.WEBHOOK_TYPE = 'json';
      });

      it('sends webhook with generic JSON format', async () => {
        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        expect(global.fetch).toHaveBeenCalledWith(
          'https://example.com/webhook',
          expect.objectContaining({
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
          })
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        expect(callBody).toMatchObject({
          event: 'receipt_parsed',
          sessionId: 'test-session-id',
          file: {
            url: 'https://example.com/receipt.jpg',
            name: 'receipt.jpg',
            mimeType: 'image/jpeg',
          },
          receipt: {
            restaurant: 'Test Restaurant',
            date: '2026-01-10',
            subtotal: 20.0,
            tax: 2.0,
            tip: 3.0,
            total: 25.0,
            items: [
              { name: 'Burger', price: 10.0, quantity: 2 },
              { name: 'Fries', price: 5.0, quantity: 1 },
            ],
          },
        });

        expect(callBody.timestamp).toBeDefined();
        expect(new Date(callBody.timestamp).getTime()).toBeGreaterThan(0);
      });

      it('includes the LLM provider and model in JSON format', async () => {
        await sendReceiptParsedNotification(
          mockReceipt,
          null,
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null,
          { provider: 'openrouter', model: 'openai/gpt-6-luna' }
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );
        expect(callBody.llm).toEqual({ provider: 'openrouter', model: 'openai/gpt-6-luna' });
      });

      it('sends llm as null when not provided', async () => {
        await sendReceiptParsedNotification(
          mockReceipt,
          null,
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );
        expect(callBody.llm).toBeNull();
      });

      it('handles null file URL in JSON format', async () => {
        await sendReceiptParsedNotification(
          mockReceipt,
          null,
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        expect(callBody.file.url).toBeNull();
      });
    });

    describe('error handling', () => {
      it('skips when webhook URL not configured', async () => {
        delete process.env.WEBHOOK_URL;

        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        expect(global.fetch).not.toHaveBeenCalled();
      });

      it('handles unknown webhook type gracefully', async () => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';
        process.env.WEBHOOK_TYPE = 'unknown-type';

        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        expect(global.fetch).not.toHaveBeenCalled();
      });

      it('handles fetch errors gracefully', async () => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';
        (global.fetch as jest.Mock).mockRejectedValue(new Error('Network error'));

        // Should not throw
        await expect(
          sendReceiptParsedNotification(
            mockReceipt,
            'https://example.com/receipt.jpg',
            'test-session-id',
            'receipt.jpg',
            'image/jpeg',
            null
          )
        ).resolves.toBeUndefined();
      });

      it('handles HTTP errors gracefully', async () => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';
        (global.fetch as jest.Mock).mockResolvedValue({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        });

        // Should not throw
        await expect(
          sendReceiptParsedNotification(
            mockReceipt,
            'https://example.com/receipt.jpg',
            'test-session-id',
            'receipt.jpg',
            'image/jpeg',
            null
          )
        ).resolves.toBeUndefined();
      });

      it('respects 5-second timeout', async () => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';

        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        const fetchCall = (global.fetch as jest.Mock).mock.calls[0][1];
        expect(fetchCall.signal).toBeDefined();
        expect(fetchCall.signal.constructor.name).toBe('AbortSignal');
      });
    });

    describe('with geolocation data', () => {
      it.each([
        ['photo', 'Approximate photo location'],
        ['ip', 'Approximate IP location'],
      ] as const)('labels the map pin for a %s location', async (source, label) => {
        process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';

        await sendReceiptParsedNotification(
          mockReceipt, null, 'test-session-id', 'receipt.jpg', 'image/jpeg',
          { country: 'DE', region: null, city: 'Ismaning', latitude: '48.32', longitude: '11.66', source }
        );

        const body = (global.fetch as jest.Mock).mock.calls[0][1].body;
        expect(body).toContain(`Ismaning, DE · <https://www.google.com/maps/search/?api=1&query=48.32%2C11.66|${label} on Google Maps>`);
      });

      it.each([
        ['null', null, null],
        ['empty', '', ''],
        ['NaN', 'abc', 'def'],
        ['out of range', '91', '10'],
      ])('shows only the place name when coordinates are %s', async (_label, latitude, longitude) => {
        process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';

        await sendReceiptParsedNotification(
          mockReceipt, null, 'test-session-id', 'receipt.jpg', 'image/jpeg',
          { country: 'US', region: 'CA', city: 'San Francisco', latitude, longitude }
        );

        const body = (global.fetch as jest.Mock).mock.calls[0][1].body;
        expect(body).toContain('San Francisco, CA, US');
        expect(body).not.toContain('google.com/maps');
      });

      it('includes geolocation in Slack webhook when provided', async () => {
        process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';

        const geolocation = {
          country: 'US',
          region: 'CA',
          city: 'San Francisco',
          latitude: '37.7749',
          longitude: '-122.4194',
        };

        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          geolocation
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        const bodyString = JSON.stringify(callBody);
        expect(bodyString).toContain('San Francisco, CA, US');
        expect(bodyString).toContain('https://www.google.com/maps/search/?api=1&query=37.7749%2C-122.4194|Approximate IP location on Google Maps');
      });

      it('includes geolocation in JSON webhook when provided', async () => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';
        process.env.WEBHOOK_TYPE = 'json';

        const geolocation = {
          country: 'US',
          region: 'CA',
          city: 'San Francisco',
          latitude: '37.7749',
          longitude: '-122.4194',
        };

        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          geolocation
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        expect(callBody.geolocation).toEqual(geolocation);
      });

      it.each(['photo', 'ip'] as const)('passes geolocation.source "%s" through in the JSON webhook', async (source) => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';
        process.env.WEBHOOK_TYPE = 'json';

        await sendReceiptParsedNotification(
          mockReceipt, null, 'test-session-id', 'receipt.jpg', 'image/jpeg',
          { country: 'DE', region: null, city: 'Ismaning', latitude: '48.32', longitude: '11.66', source }
        );

        const callBody = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);
        expect(callBody.geolocation.source).toBe(source);
      });

      it('handles null geolocation gracefully', async () => {
        process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';

        await sendReceiptParsedNotification(
          mockReceipt,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        // Should not have a location section when geolocation is null
        const bodyString = JSON.stringify(callBody);
        expect(bodyString).not.toContain('*Location:*');
      });
    });

    describe('receipt with null values', () => {
      it('handles null restaurant and date', async () => {
        process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';

        const receiptWithNulls: Receipt = {
          ...mockReceipt,
          restaurant: null,
          date: null,
        };

        await sendReceiptParsedNotification(
          receiptWithNulls,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        const bodyString = JSON.stringify(callBody);
        expect(bodyString).toContain('Unknown'); // Should show "Unknown" for null restaurant
      });

      it('handles null tip', async () => {
        process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';

        const receiptWithNullTip: Receipt = {
          ...mockReceipt,
          tip: null,
        };

        await sendReceiptParsedNotification(
          receiptWithNullTip,
          'https://example.com/receipt.jpg',
          'test-session-id',
          'receipt.jpg',
          'image/jpeg',
          null
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        const bodyString = JSON.stringify(callBody);
        expect(bodyString).toContain('$0.00'); // Null tip should show as $0.00
      });
    });
  });


  describe('currency symbol formatting', () => {
    beforeEach(() => {
      process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true });
      jest.clearAllMocks();
    });

    const getPayload = () =>
      JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);

    it("uses the receipt currency's symbol in Slack amounts", async () => {
      await sendReceiptParsedNotification(
        { ...mockReceipt, currency: 'EUR' },
        null,
        'test-session-id',
        'receipt.jpg',
        'image/jpeg',
        null
      );

      const bodyString = JSON.stringify(getPayload());
      expect(bodyString).toContain('\u20ac25.00'); // Total
      expect(bodyString).toContain('Burger - \u20ac10.00');
      expect(bodyString).not.toContain('$25.00');
    });

    it('defaults to $ for USD and missing currency', async () => {
      const noCurrency = { ...mockReceipt } as Partial<Receipt>;
      delete noCurrency.currency;

      await sendReceiptParsedNotification(
        noCurrency as Receipt,
        null,
        'test-session-id',
        'receipt.jpg',
        'image/jpeg',
        null
      );

      const bodyString = JSON.stringify(getPayload());
      expect(bodyString).toContain('$25.00');
    });

    const send = (receipt: Receipt) =>
      sendReceiptParsedNotification(
        receipt,
        null,
        'test-session-id',
        'receipt.jpg',
        'image/jpeg',
        null
      );

    /** The amount, breakdown and item text of a Slack payload, in order. */
    const slackAmounts = () => {
      const { blocks } = getPayload();
      return [
        blocks[1].fields[2].text,
        ...blocks[2].fields.map((field: { text: string }) => field.text),
        blocks[3].text.text,
      ];
    };

    it.each([
      ['JPY', '\uffe5'],
      ['KRW', '\u20a9'],
    ])('shows %s Slack amounts without decimals', async (currency, symbol) => {
      await send({
        ...mockReceipt,
        currency,
        subtotal: 1200,
        tax: 120,
        fees: 50,
        tip: 180,
        total: 1550,
        items: [
          { name: 'Ramen', price: 500, quantity: 2 },
          { name: 'Gyoza', price: 200, quantity: 1 },
        ],
      });

      expect(slackAmounts()).toEqual([
        `*Total:*\n${symbol}1550`,
        `*Subtotal:*\n${symbol}1200`,
        `*Tax:*\n${symbol}120`,
        `*Fees:*\n${symbol}50`,
        `*Tip:*\n${symbol}180`,
        `*Items (2):*\n• Ramen - ${symbol}500 (x2)\n• Gyoza - ${symbol}200`,
      ]);
    });

    it('shows a missing zero-decimal amount as 0 without decimals', async () => {
      await send({ ...mockReceipt, currency: 'JPY', tip: null });

      expect(slackAmounts()).toContain('*Tip:*\n\uffe50');
    });

    it.each([
      ['USD', '$'],
      ['EUR', '\u20ac'],
    ])('keeps two decimals and no digit grouping for %s', async (currency, symbol) => {
      await send({
        ...mockReceipt,
        currency,
        subtotal: 1200,
        tax: 120.5,
        fees: 0.75,
        tip: null,
        total: 1321.25,
        items: [{ name: 'Banquet', price: 600, quantity: 2 }],
      });

      expect(slackAmounts()).toEqual([
        `*Total:*\n${symbol}1321.25`,
        `*Subtotal:*\n${symbol}1200.00`,
        `*Tax:*\n${symbol}120.50`,
        `*Fees:*\n${symbol}0.75`,
        `*Tip:*\n${symbol}0.00`,
        `*Items (1):*\n• Banquet - ${symbol}600.00 (x2)`,
      ]);
    });

    it('sends raw numbers in the JSON payload for zero-decimal currencies', async () => {
      process.env.WEBHOOK_TYPE = 'json';

      await send({
        ...mockReceipt,
        currency: 'JPY',
        subtotal: 1200,
        tax: 120,
        tip: 180,
        total: 1500,
        items: [{ name: 'Ramen', price: 600, quantity: 2 }],
      });

      expect(getPayload().receipt).toMatchObject({
        subtotal: 1200,
        tax: 120,
        tip: 180,
        total: 1500,
        items: [{ name: 'Ramen', price: 600, quantity: 2 }],
      });
    });
  });

  describe('sendErrorNotification', () => {
    describe('with Slack formatter (default)', () => {
      beforeEach(() => {
        process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';
      });

      it('sends error notification with red color attachment', async () => {
        await sendErrorNotification('llm_rate_limit', 'Rate limit exceeded', {
          sessionId: 'test-session-id',
          fileName: 'receipt.jpg',
          mimeType: 'image/jpeg',
        });

        expect(global.fetch).toHaveBeenCalledWith(
          'https://hooks.slack.com/test',
          expect.objectContaining({
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
          })
        );

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        expect(callBody.text).toContain('Receipt Parse Error');
        expect(callBody.attachments).toHaveLength(1);
        expect(callBody.attachments[0].color).toBe('#E74C3C');

        const blocks = callBody.attachments[0].blocks;
        expect(blocks).toContainEqual(
          expect.objectContaining({
            type: 'header',
            text: expect.objectContaining({
              text: '⚠️ Receipt Parse Error',
            }),
          })
        );

        const bodyString = JSON.stringify(blocks);
        expect(bodyString).toContain('llm_rate_limit');
        expect(bodyString).toContain('Rate limit exceeded');
        expect(bodyString).toContain('test-session-id');
      });

      it('includes file image when fileUrl and image mimeType provided', async () => {
        await sendErrorNotification('zod_validation', 'Validation failed', {
          sessionId: 'test-session-id',
          fileName: 'receipt.jpg',
          mimeType: 'image/jpeg',
          fileUrl: 'https://example.com/receipt.jpg',
        });

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        const blocks = callBody.attachments[0].blocks;
        expect(blocks).toContainEqual(
          expect.objectContaining({
            type: 'image',
            image_url: 'https://example.com/receipt.jpg',
          })
        );
      });

      it('includes file link for PDF fileUrl', async () => {
        await sendErrorNotification('zod_validation', 'Validation failed', {
          fileUrl: 'https://example.com/receipt.pdf',
          mimeType: 'application/pdf',
        });

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        const blocks = callBody.attachments[0].blocks;
        const bodyString = JSON.stringify(blocks);
        expect(bodyString).toContain('View Receipt File');
        expect(bodyString).toContain('https://example.com/receipt.pdf');
      });

      it('includes geolocation when provided', async () => {
        await sendErrorNotification('anthropic_api_error', 'API error', {
          sessionId: 'test-session-id',
          geolocation: {
            country: 'US',
            region: 'CA',
            city: 'San Francisco',
            latitude: '37.7749',
            longitude: '-122.4194',
          },
        });

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        const bodyString = JSON.stringify(callBody);
        expect(bodyString).toContain('San Francisco, CA, US');
        expect(bodyString).toContain('https://www.google.com/maps/search/?api=1&query=37.7749%2C-122.4194|Approximate IP location on Google Maps');
      });

      it('links a photo location on error notifications', async () => {
        await sendErrorNotification('llm_api_error', 'boom', {
          geolocation: { country: 'DE', region: null, city: 'Ismaning', latitude: '48.32', longitude: '11.66', source: 'photo' },
        });

        const body = (global.fetch as jest.Mock).mock.calls[0][1].body;
        expect(body).toContain('Approximate photo location on Google Maps');
      });

      it('omits the location section when there is no place name or coordinates', async () => {
        await sendErrorNotification('llm_api_error', 'boom', {
          geolocation: { country: null, region: null, city: null, latitude: null, longitude: null },
        });

        const body = (global.fetch as jest.Mock).mock.calls[0][1].body;
        expect(body).not.toContain('Location:');
      });

      it('includes the LLM provider and model when provided', async () => {
        await sendErrorNotification('llm_api_error', 'boom', {
          llm: { provider: 'openai', model: 'gpt-6-luna' },
        });

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );
        const fields = callBody.attachments[0].blocks[1].fields;
        expect(fields).toContainEqual({ type: 'mrkdwn', text: '*Model:*\nopenai/gpt-6-luna' });
      });

      it('includes context footer with file info', async () => {
        await sendErrorNotification('json_parse_error', 'Parse failed', {
          fileName: 'receipt.png',
          mimeType: 'image/png',
        });

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        const blocks = callBody.attachments[0].blocks;
        expect(blocks).toContainEqual(
          expect.objectContaining({
            type: 'context',
            elements: expect.arrayContaining([
              expect.objectContaining({
                text: 'File: receipt.png (image/png)',
              }),
            ]),
          })
        );
      });
    });

    describe('with JSON formatter', () => {
      beforeEach(() => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';
        process.env.WEBHOOK_TYPE = 'json';
      });

      it('sends error in generic JSON format', async () => {
        await sendErrorNotification('llm_rate_limit', 'Rate limit exceeded', {
          sessionId: 'test-session-id',
          fileName: 'receipt.jpg',
          mimeType: 'image/jpeg',
          fileUrl: 'https://example.com/receipt.jpg',
        });

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        expect(callBody).toMatchObject({
          event: 'receipt_parse_error',
          errorType: 'llm_rate_limit',
          errorMessage: 'Rate limit exceeded',
          sessionId: 'test-session-id',
          file: {
            url: 'https://example.com/receipt.jpg',
            name: 'receipt.jpg',
            mimeType: 'image/jpeg',
          },
        });

        expect(callBody.timestamp).toBeDefined();
      });

      it('includes the LLM provider and model when provided', async () => {
        await sendErrorNotification('llm_api_error', 'boom', {
          llm: { provider: 'openai', model: 'gpt-6-luna' },
        });

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );
        expect(callBody.llm).toEqual({ provider: 'openai', model: 'gpt-6-luna' });
      });

      it('handles minimal context', async () => {
        await sendErrorNotification('unexpected_error', 'Something broke');

        const callBody = JSON.parse(
          (global.fetch as jest.Mock).mock.calls[0][1].body
        );

        expect(callBody).toMatchObject({
          event: 'receipt_parse_error',
          errorType: 'unexpected_error',
          errorMessage: 'Something broke',
          sessionId: null,
          file: { url: null, name: null, mimeType: null },
        });
      });
    });

    describe('error handling', () => {
      it('skips when webhook URL not configured', async () => {
        delete process.env.WEBHOOK_URL;

        await sendErrorNotification('test_error', 'test message');

        expect(global.fetch).not.toHaveBeenCalled();
      });

      it('does not throw on fetch failure', async () => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';
        (global.fetch as jest.Mock).mockRejectedValue(new Error('Network error'));

        await expect(
          sendErrorNotification('test_error', 'test message')
        ).resolves.toBeUndefined();
      });

      it('does not throw on HTTP error', async () => {
        process.env.WEBHOOK_URL = 'https://example.com/webhook';
        (global.fetch as jest.Mock).mockResolvedValue({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        });

        await expect(
          sendErrorNotification('test_error', 'test message')
        ).resolves.toBeUndefined();
      });
    });
  });

  describe('sourceUrl (pasted receipt links)', () => {
    const link = 'https://www.toasttab.com/receipts/abc/def';
    const llm = { provider: 'anthropic', model: 'm' };
    const body = () =>
      JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body);

    it('shows the source link in the Slack footer', async () => {
      process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';
      await sendReceiptParsedNotification(
        mockReceipt, 'https://utfs.io/f/x.png', 'sid', 'www.toasttab.com.png',
        'image/png', null, llm, link
      );
      expect(JSON.stringify(body())).toContain(`Source: ${link}`);
    });

    it('omits the source line for uploaded files', async () => {
      process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';
      await sendReceiptParsedNotification(
        mockReceipt, null, 'sid', 'receipt.jpg', 'image/jpeg', null, llm
      );
      expect(JSON.stringify(body())).not.toContain('Source:');
    });

    it('adds file.sourceUrl to the JSON payload only when present', async () => {
      process.env.WEBHOOK_URL = 'https://example.com/hook';
      process.env.WEBHOOK_TYPE = 'json';
      await sendReceiptParsedNotification(
        mockReceipt, null, 'sid', 'a.png', 'image/png', null, llm, link
      );
      expect(body().file).toEqual({
        url: null, name: 'a.png', mimeType: 'image/png', sourceUrl: link,
      });

      (global.fetch as jest.Mock).mockClear();
      await sendReceiptParsedNotification(
        mockReceipt, null, 'sid', 'a.png', 'image/png', null, llm
      );
      expect(body().file).not.toHaveProperty('sourceUrl');
    });

    it('includes the source link in error notifications', async () => {
      process.env.WEBHOOK_URL = 'https://hooks.slack.com/test';
      await sendErrorNotification('url_not_found', 'gone', {
        fileName: link, sourceUrl: link,
      });
      expect(JSON.stringify(body())).toContain(`Source: ${link}`);

      (global.fetch as jest.Mock).mockClear();
      process.env.WEBHOOK_TYPE = 'json';
      await sendErrorNotification('url_not_found', 'gone', { sourceUrl: link });
      expect(body().file.sourceUrl).toBe(link);
    });
  });
});
