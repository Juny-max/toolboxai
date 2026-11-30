"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";

const useDebounce = <T,>(value: T, delay: number): T => {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delay);
    return () => {
      clearTimeout(handler);
    };
  }, [value, delay]);
  return debouncedValue;
};

export function QrCodeGenerator() {
  const [text, setText] = useState("https://firebase.google.com/studio");
  const [foregroundColor, setForegroundColor] = useState("#000000");
  const [backgroundColor, setBackgroundColor] = useState("#ffffff");
  const [caption, setCaption] = useState("");
  const [qrCodeUrl, setQrCodeUrl] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [previewError, setPreviewError] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const debouncedText = useDebounce(text, 500);

  const getLuminance = (hex: string) => {
    const channels = hex.match(/[a-f\d]{2}/gi)?.map((channel) => {
      const value = parseInt(channel, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    if (!channels || channels.length !== 3) return null;
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };

  const foregroundLuminance = getLuminance(foregroundColor);
  const backgroundLuminance = getLuminance(backgroundColor);
  const contrastRatio =
    foregroundLuminance === null || backgroundLuminance === null
      ? 0
      : (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
        (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
  const hasAccessibleContrast = contrastRatio >= 4.5;

  useEffect(() => {
    if (debouncedText && hasAccessibleContrast) {
      setIsLoading(true);
      setPreviewError(false);
      const params = new URLSearchParams({
        data: debouncedText,
        color: foregroundColor.slice(1),
        bgcolor: backgroundColor.slice(1),
      });
      const url = `/api/qr-code?${params}`;
      setQrCodeUrl(url);
    } else {
      setQrCodeUrl("");
      setIsLoading(false);
    }
  }, [debouncedText, foregroundColor, backgroundColor, hasAccessibleContrast]);

  const handleDownload = async () => {
    if (!qrCodeUrl || !hasAccessibleContrast) return;
    setIsDownloading(true);
    setDownloadError("");
    let imageUrl: string | null = null;
    let downloadUrl: string | null = null;

    try {
      const response = await fetch(qrCodeUrl);
      if (!response.ok) throw new Error("Unable to download the QR code. Please try again.");

      const qrImageUrl = URL.createObjectURL(await response.blob());
      imageUrl = qrImageUrl;
      const image = new window.Image();
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error("Unable to prepare the QR code image."));
        image.src = qrImageUrl;
      });

      const canvas = document.createElement("canvas");
      canvas.width = 300;
      canvas.height = caption.trim() ? 360 : 300;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Unable to prepare the QR code image.");

      context.fillStyle = backgroundColor;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, 300, 300);
      if (caption.trim()) {
        context.fillStyle = foregroundColor;
        context.font = "600 16px system-ui, sans-serif";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(caption.trim(), 150, 330, 270);
      }

      const pngBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Unable to create the QR code download."));
        }, "image/png");
      });
      downloadUrl = URL.createObjectURL(pngBlob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = "qrcode.png";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error("QR code download failed:", error);
      setDownloadError(
        error instanceof Error ? error.message : "Unable to download the QR code. Please try again."
      );
    } finally {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      if (downloadUrl) {
        const urlToRevoke = downloadUrl;
        window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000);
      }
      setIsDownloading(false);
    }
  };

  return (
    <div className="grid md:grid-cols-2 gap-8">
      <Card>
        <CardContent className="p-6 space-y-4">
          <div>
            <Label htmlFor="qr-text">Text or URL</Label>
            <Input
              id="qr-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Enter text or URL to encode"
              className="mt-1"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label htmlFor="qr-foreground">QR color</Label>
              <Input
                id="qr-foreground"
                type="color"
                value={foregroundColor}
                onChange={(event) => setForegroundColor(event.target.value)}
                className="h-10 p-1"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qr-background">Background color</Label>
              <Input
                id="qr-background"
                type="color"
                value={backgroundColor}
                onChange={(event) => setBackgroundColor(event.target.value)}
                className="h-10 p-1"
              />
            </div>
          </div>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {hasAccessibleContrast
              ? `Contrast: ${contrastRatio.toFixed(2)}:1`
              : `Use colors with at least 4.5:1 contrast (currently ${contrastRatio.toFixed(2)}:1).`}
          </p>
          <div>
            <Label htmlFor="qr-caption">Caption (optional)</Label>
            <Input
              id="qr-caption"
              value={caption}
              onChange={(event) => setCaption(event.target.value)}
              placeholder="Add a caption below your QR code"
              maxLength={40}
              className="mt-1"
            />
          </div>
        </CardContent>
      </Card>
      <Card className="flex flex-col items-center justify-center p-6">
        <div
          className="relative flex w-full max-w-[300px] aspect-square items-center justify-center overflow-hidden rounded-lg"
          style={{ backgroundColor }}
        >
          {isLoading && <Skeleton className="absolute inset-0 rounded-lg" />}
          {qrCodeUrl && hasAccessibleContrast && !previewError && (
            <Image
              src={qrCodeUrl}
              alt="Generated QR Code"
              width={300}
              height={300}
              className="rounded-lg w-full h-auto"
              onLoad={() => setIsLoading(false)}
              onError={() => {
                setIsLoading(false);
                setPreviewError(true);
              }}
            />
          )}
          {!isLoading && !hasAccessibleContrast && (
            <p className="px-6 text-center text-sm" style={{ color: foregroundColor }}>
              Increase the contrast between the QR and background colors to preview your code.
            </p>
          )}
          {!isLoading && hasAccessibleContrast && (!qrCodeUrl || previewError) && (
            <p className="px-6 text-center text-sm text-muted-foreground">
              {previewError
                ? "The QR code could not be generated. Please try again."
                : "Enter text or a URL to generate a QR code."}
            </p>
          )}
        </div>
        {caption.trim() && (
          <p
            className="mt-3 w-full max-w-[300px] break-words px-2 text-center text-sm font-semibold"
            style={{ color: foregroundColor, backgroundColor }}
            title={caption.trim()}
          >
            {caption.trim()}
          </p>
        )}
        <CardFooter className="mt-6">
          <div className="space-y-2 text-center">
            <Button
              onClick={handleDownload}
              disabled={!qrCodeUrl || isLoading || !hasAccessibleContrast || isDownloading}
            >
              <Download className="mr-2 h-4 w-4" />
              {isDownloading ? "Preparing PNG..." : "Download PNG"}
            </Button>
            {downloadError && <p className="text-sm text-destructive">{downloadError}</p>}
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
