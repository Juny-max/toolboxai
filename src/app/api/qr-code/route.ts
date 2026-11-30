import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  getRateLimitIdentifier,
  withApiRateLimitHeaders,
} from "@/lib/security/rate-limit";

const getLuminance = (hex: string) => {
  const channels = hex.match(/[a-f\d]{2}/gi)?.map((channel) => {
    const value = parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });

  if (!channels || channels.length !== 3) return null;
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

const hasAccessibleContrast = (foreground: string, background: string) => {
  const foregroundLuminance = getLuminance(foreground);
  const backgroundLuminance = getLuminance(background);
  if (foregroundLuminance === null || backgroundLuminance === null) return false;

  const lighter = Math.max(foregroundLuminance, backgroundLuminance);
  const darker = Math.min(foregroundLuminance, backgroundLuminance);
  return (lighter + 0.05) / (darker + 0.05) >= 4.5;
};

export async function GET(req: NextRequest) {
  const limitResult = await checkRateLimit(
    `qr-code:${getRateLimitIdentifier(req)}`,
    60,
    10 * 60 * 1000
  );
  const headers = new Headers();
  withApiRateLimitHeaders(headers, limitResult);

  if (!limitResult.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again later." },
      { status: 429, headers }
    );
  }

  const data = req.nextUrl.searchParams.get("data")?.trim();
  if (!data || data.length > 2000) {
    return NextResponse.json(
      { error: "Enter text or a URL up to 2,000 characters." },
      { status: 400, headers }
    );
  }

  const color = req.nextUrl.searchParams.get("color") ?? "000000";
  const backgroundColor = req.nextUrl.searchParams.get("bgcolor") ?? "ffffff";
  if (
    !/^[a-f\d]{6}$/i.test(color) ||
    !/^[a-f\d]{6}$/i.test(backgroundColor) ||
    !hasAccessibleContrast(color, backgroundColor)
  ) {
    return NextResponse.json(
      { error: "Choose colors with at least a 4.5:1 contrast ratio." },
      { status: 400, headers }
    );
  }

  const upstreamUrl = new URL("https://api.qrserver.com/v1/create-qr-code/");
  upstreamUrl.searchParams.set("size", "300x300");
  upstreamUrl.searchParams.set("data", data);
  upstreamUrl.searchParams.set("format", "png");
  upstreamUrl.searchParams.set("color", color);
  upstreamUrl.searchParams.set("bgcolor", backgroundColor);

  try {
    const response = await fetch(upstreamUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      console.error("QR code provider request failed:", response.status);
      return NextResponse.json(
        { error: "Unable to generate the QR code. Please try again." },
        { status: 502, headers }
      );
    }

    const contentType = response.headers.get("content-type");
    if (!contentType?.includes("image/png")) {
      console.error("QR code provider returned an unexpected content type:", contentType);
      return NextResponse.json(
        { error: "Unable to generate the QR code. Please try again." },
        { status: 502, headers }
      );
    }

    headers.set("Content-Type", "image/png");
    headers.set("Cache-Control", "no-store");
    headers.set(
      "Content-Disposition",
      req.nextUrl.searchParams.get("download") === "1"
        ? 'attachment; filename="qrcode.png"'
        : "inline"
    );

    return new NextResponse(await response.arrayBuffer(), { headers });
  } catch (error) {
    console.error("QR code provider request failed:", error);
    return NextResponse.json(
      { error: "Unable to generate the QR code. Please try again." },
      { status: 502, headers }
    );
  }
}
