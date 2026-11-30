-- Preserve existing printed QR and access state. Off/on never rotates its token.
ALTER TABLE "Table" ADD COLUMN "qrActive" BOOLEAN NOT NULL DEFAULT true;
