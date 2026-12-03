import express from "express";
import {
  blockChatUser,
  createChatRealtimeConnection,
  createChatCommunity,
  createChatGroup,
  createOrReopenSupportConversation,
  createDirectConversation,
  createChatStatus,
  deleteChatMessage,
  deleteChatRealtimeConnection,
  deleteChatStatus,
  getChatMedia,
  getChatProfile,
  getChatProfileAvatar,
  getChatRealtimeToken,
  getChatStorageUsage,
  getChatMessages,
  getChatPreferences,
  getCommunityChatSummary,
  getChatStatusMedia,
  listChatStatuses,
  listBlockedChatUsers,
  listChatConversations,
  markChatMessagesRead,
  searchChatMessages,
  reportChatMessage,
  reportChatUser,
  refreshChatRealtimeConnection,
  searchChatUsers,
  sendChatMessage,
  streamChatEvents,
  toggleChatReaction,
  updateChatPresence,
  updateChatProfileAvatar,
  updateChatPreferences,
  unblockChatUser,
} from "../controllers/chatController.js";
import { requireAuth } from "../middleware/authenticate.js";
import {
  parseChatAttachment,
  parseChatProfilePhoto,
  parseChatStatusMedia,
} from "../services/chatMedia.js";

const router = express.Router();

router.use(requireAuth);
router.get("/events", streamChatEvents);
router.get("/realtime-token", getChatRealtimeToken);
router.post("/realtime/connections", createChatRealtimeConnection);
router.patch("/realtime/connections/:connectionId", refreshChatRealtimeConnection);
router.delete("/realtime/connections/:connectionId", deleteChatRealtimeConnection);
router.get("/messages/search", searchChatMessages);
router.get("/community/summary", getCommunityChatSummary);
router.get("/preferences", getChatPreferences);
router.patch("/preferences", updateChatPreferences);
router.get("/profile", getChatProfile);
router.get("/storage", getChatStorageUsage);
router.post("/profile/avatar", parseChatProfilePhoto, updateChatProfileAvatar);
router.get("/users/:userId/avatar", getChatProfileAvatar);
router.get("/statuses", listChatStatuses);
router.post("/statuses", parseChatStatusMedia, createChatStatus);
router.get("/statuses/:statusId/media", getChatStatusMedia);
router.delete("/statuses/:statusId", deleteChatStatus);
router.post("/presence", updateChatPresence);
router.get("/users", searchChatUsers);
router.post("/users/:userId/report", reportChatUser);
router.get("/blocks", listBlockedChatUsers);
router.post("/blocks", blockChatUser);
router.delete("/blocks/:userId", unblockChatUser);
router.get("/conversations", listChatConversations);
router.post("/conversations", createDirectConversation);
router.post("/support", createOrReopenSupportConversation);
router.post("/groups", createChatGroup);
router.post("/communities", createChatCommunity);
router.get("/conversations/:conversationId/messages", getChatMessages);
router.post(
  "/conversations/:conversationId/messages",
  parseChatAttachment,
  sendChatMessage,
);
router.post("/messages/receipts/read", markChatMessagesRead);
router.get("/messages/:messageId/media", getChatMedia);
router.delete("/messages/:messageId", deleteChatMessage);
router.post("/messages/:messageId/reactions", toggleChatReaction);
router.post("/messages/:messageId/report", reportChatMessage);

export default router;
