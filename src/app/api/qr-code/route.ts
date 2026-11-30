import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  getRateLimitIdentifier,
  withApiRateLimitHeaders,
} from "@/lib/security/rate-limit";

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

  const upstreamUrl = new URL("https://api.qrserver.com/v1/create-qr-code/");
  upstreamUrl.searchParams.set("size", "300x300");
  upstreamUrl.searchParams.set("data", data);
  upstreamUrl.searchParams.set("format", "png");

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
