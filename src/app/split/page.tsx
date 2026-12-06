import type { Metadata } from "next";
import {
  getSplitPreview,
  SPLIT_PREVIEW_IMAGE_PATH,
  splitPreviewImageQuery,
} from "@/lib/split-preview";
import { SplitPageClient } from "./split-page-client";

// The split data lives in the query string. The page itself renders on the
// client (it also works offline from the precached shell); only the link
// preview metadata is built on the server, so iMessage, Slack, etc. show what
// the split is for and how much it is.
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const params = await searchParams;
  const preview = getSplitPreview(params);
  if (!preview) {
    return { title: "Split | Receipt Splitter" };
  }

  const image = {
    url: `${SPLIT_PREVIEW_IMAGE_PATH}?${splitPreviewImageQuery(params)}`,
    width: 1200,
    height: 630,
    alt: `${preview.title}. ${preview.callToAction}.`,
  };

  return {
    title: preview.title,
    description: preview.description,
    openGraph: {
      title: preview.title,
      description: preview.description,
      siteName: "Receipt Splitter",
      type: "website",
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: preview.title,
      description: preview.description,
      images: [image],
    },
  };
}

export default function SplitPage() {
  return <SplitPageClient />;
}
