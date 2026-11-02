import { EventEmitter } from "node:events";
import pg from "pg";

const { Client } = pg;
const events = new EventEmitter();
events.setMaxListeners(0);

let listener;
let reconnectTimer;
let connecting = false;

export const subscribeToChatEvents = (callback) => {
  events.on("message", callback);
  return () => events.off("message", callback);
};

export const subscribeToChatNotifications = async (callback, onError) => {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL must be set to stream chat updates.");

  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: true },
  });
  let closed = false;
  client.on("notification", (notification) => {
    if (notification.channel === "chat_messages" && notification.payload) {
      callback(notification.payload);
    }
  });
  client.on("error", (error) => {
    if (!closed) onError(error);
  });

  await client.connect();
  await client.query("LISTEN chat_messages");
  return async () => {
    closed = true;
    await client.end();
  };
};

export const stopChatEventListener = async () => {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = undefined;
  const current = listener;
  listener = undefined;
  if (current) await current.end();
};

export const startChatEventListener = async () => {
  if (listener || connecting) return;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return;

  connecting = true;
  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: true },
  });

  client.on("notification", (notification) => {
    if (notification.channel === "chat_messages" && notification.payload) {
      events.emit("message", notification.payload);
    }
  });

  client.on("error", (error) => {
    console.error("Chat event listener failed:", error.message);
    if (listener === client) listener = undefined;
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = undefined;
        void startChatEventListener();
      }, 5000);
      reconnectTimer.unref();
    }
  });

  try {
    await client.connect();
    await client.query("LISTEN chat_messages");
    listener = client;
  } catch (error) {
    console.error("Unable to start chat event listener:", error.message);
    await client.end().catch((endError) => {
      console.error("Unable to close failed chat event listener:", endError.message);
    });
    if (!reconnectTimer) {
      reconnectTimer = setTimeout(() => {
        reconnectTimer = undefined;
        void startChatEventListener();
      }, 5000);
      reconnectTimer.unref();
    }
  } finally {
    connecting = false;
  }
};
