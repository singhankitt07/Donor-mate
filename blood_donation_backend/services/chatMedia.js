import { randomUUID } from "node:crypto";
import multer from "multer";
import sharp from "sharp";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const maxAttachmentBytes = 3 * 1024 * 1024;
const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const audioExtensions = new Map([
  ["audio/mp4", "m4a"],
  ["audio/mpeg", "mp3"],
  ["audio/ogg", "ogg"],
  ["audio/wav", "wav"],
  ["audio/webm", "webm"],
  ["audio/x-wav", "wav"],
]);

const normalizeMimeType = (mimeType) => mimeType.split(";")[0].trim().toLowerCase();

let client;

export class ChatMediaConfigurationError extends Error {}
export class ChatAttachmentValidationError extends Error {}

const getChatMediaConfig = () => {
  const bucket = process.env.CHAT_MEDIA_BUCKET_NAME;
  const region = process.env.AWS_REGION;
  const accessKeyId = process.env.CHAT_MEDIA_ACCESS_KEY_ID;
  const secretAccessKey = process.env.CHAT_MEDIA_SECRET_ACCESS_KEY;
  if (!bucket || !region) {
    throw new ChatMediaConfigurationError("Private chat media storage is not configured.");
  }
  if (Boolean(accessKeyId) !== Boolean(secretAccessKey)) {
    throw new ChatMediaConfigurationError("Both private chat media access credentials must be configured.");
  }
  return {
    bucket,
    region,
    endpoint: process.env.CHAT_MEDIA_S3_ENDPOINT || undefined,
    credentials: accessKeyId && secretAccessKey
      ? { accessKeyId, secretAccessKey }
      : undefined,
  };
};

const getChatMediaClient = () => {
  const { region, endpoint, credentials } = getChatMediaConfig();
  if (!client) {
    client = new S3Client({
      region,
      endpoint,
      credentials,
      forcePathStyle: process.env.CHAT_MEDIA_S3_FORCE_PATH_STYLE === "true",
    });
  }
  return client;
};

const singleAttachment = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxAttachmentBytes, files: 1, fields: 2, fieldSize: 2200 },
  fileFilter(_req, file, callback) {
    const mimeType = normalizeMimeType(file.mimetype);
    if (imageTypes.has(mimeType) || audioExtensions.has(mimeType)) {
      callback(null, true);
      return;
    }
    callback(new Error("Choose a JPEG, PNG, or WebP image, or a supported audio recording."));
  },
}).single("attachment");

export const parseChatAttachment = (req, res, next) => {
  singleAttachment(req, res, (error) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({ message: "Attachments must be 3 MB or smaller." });
      return;
    }
    if (error instanceof multer.MulterError) {
      res.status(400).json({ message: "The attachment could not be uploaded." });
      return;
    }
    res.status(415).json({
      message: error instanceof Error ? error.message : "This attachment type is not supported.",
    });
  });
};

export const storeChatAttachment = async (file, conversationId) => {
  const { bucket } = getChatMediaConfig();
  let body = file.buffer;
  let contentType = normalizeMimeType(file.mimetype);
  let extension;
  const isImage = imageTypes.has(contentType);

  if (isImage) {
    let image;
    try {
      image = sharp(file.buffer, { limitInputPixels: 20_000_000 });
      const metadata = await image.metadata();
      if (!["jpeg", "png", "webp"].includes(metadata.format ?? "")) {
        throw new ChatAttachmentValidationError("The selected file is not a supported image.");
      }
    } catch (error) {
      if (error instanceof ChatAttachmentValidationError) throw error;
      throw new ChatAttachmentValidationError("The selected file is not a valid supported image.");
    }
    try {
      body = await image
        .rotate()
        .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
    } catch {
      throw new ChatAttachmentValidationError("The selected image could not be processed.");
    }
    contentType = "image/webp";
    extension = "webp";
  } else {
    extension = audioExtensions.get(contentType);
  }

  if (body.length > maxAttachmentBytes) {
    throw new ChatAttachmentValidationError("The optimized attachment is larger than 3 MB.");
  }

  const key = `chat/${conversationId}/${randomUUID()}.${extension}`;
  await getChatMediaClient().send(new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: body,
    ContentLength: body.length,
    ContentType: contentType,
    ContentDisposition: "inline",
    CacheControl: "private, max-age=120",
  }));
  return {
    key,
    type: isImage ? "image" : "audio",
    mimeType: contentType,
    size: body.length,
  };
};

export const getChatAttachmentUrl = async (key, mimeType) => {
  const { bucket } = getChatMediaConfig();
  return getSignedUrl(
    getChatMediaClient(),
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentType: mimeType,
      ResponseContentDisposition: "inline",
      ResponseCacheControl: "private, max-age=60",
    }),
    { expiresIn: 60 },
  );
};

export const removeChatAttachment = async (key) => {
  const { bucket } = getChatMediaConfig();
  await getChatMediaClient().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
};
