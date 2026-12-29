package com.skatehub.controller;

import com.skatehub.pojo.PrivateConversation;
import com.skatehub.pojo.PrivateConversationPref;
import com.skatehub.pojo.ReportRecord;
import com.skatehub.pojo.message.ConversationCreateRequest;
import com.skatehub.pojo.message.MessageSendRequest;
import com.skatehub.pojo.message.PrivateConversationPageResponse;
import com.skatehub.pojo.message.PrivateConversationReadRequest;
import com.skatehub.pojo.message.PrivateHistoryView;
import com.skatehub.pojo.message.PrivateMessagePageResponse;
import com.skatehub.pojo.message.PrivateMessageSendResponse;
import com.skatehub.pojo.message.PrivateMessageUpgradeDtos.*;
import com.skatehub.pojo.message.PrivateMessageView;
import com.skatehub.pojo.message.PrivateUnreadCountResponse;
import com.skatehub.service.MemberIdentityService;
import com.skatehub.service.PrivateMessageService;
import com.skatehub.service.PrivateMessageSseService;
import com.skatehub.service.PrivateMessageUpgradeService;
import com.skatehub.service.PrivateSafetyService;
import com.skatehub.service.PrivateStickerService;
import com.skatehub.util.ApiResponse;
import com.skatehub.util.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Positive;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartHttpServletRequest;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.nio.charset.StandardCharsets;
import java.util.List;

@RestController
@PreAuthorize("hasAnyRole('USER','ADMIN')")
@RequestMapping("/api/messages")
@RequiredArgsConstructor
@Validated
public class PrivateMessageController {
    private final MemberIdentityService identity;
    private final PrivateMessageService privateMessageService;
    private final PrivateStickerService stickers;
    private final PrivateMessageUpgradeService upgradeService;
    private final PrivateMessageSseService sseService;
    private final PrivateSafetyService safetyService;

    // -------------------------------------------------------------------------
    // Real-time SSE & Typing
    // -------------------------------------------------------------------------

    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream() {
        CurrentUser actor = identity.messagingActor();
        Long key = "ADMIN".equals(actor.role()) ? -actor.id() : actor.id();
        return sseService.subscribe(key);
    }

    @PostMapping("/conversations/{conversationId}/typing")
    public ApiResponse<Void> typing(@PathVariable @Positive Long conversationId) {
        upgradeService.notifyTyping(identity.messagingActor(), conversationId);
        return ApiResponse.success();
    }

    // -------------------------------------------------------------------------
    // Stickers (up to 100, pinToTop, label, GIF/WebP)
    // -------------------------------------------------------------------------

    @GetMapping("/stickers")
    public ApiResponse<PrivateStickerService.CollectionView> stickers() {
        return ApiResponse.success(stickers.list(identity.messagingActor()));
    }

    @PostMapping(value = "/stickers", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<PrivateStickerService.Item> uploadSticker(MultipartHttpServletRequest request) {
        if (request.getMultiFileMap().size() != 1 || request.getFiles("file").size() != 1) {
            return new ApiResponse<>(400, "请选择一张图片", null);
        }
        return ApiResponse.success(stickers.upload(identity.messagingActor(), request.getFile("file")));
    }

    @PatchMapping("/stickers/{stickerId}")
    public ApiResponse<PrivateStickerService.Item> updateSticker(
            @PathVariable @Positive Long stickerId,
            @RequestBody StickerUpdateRequest request) {
        return ApiResponse.success(stickers.update(
                identity.messagingActor(),
                stickerId,
                request == null ? null : request.pinToTop(),
                request == null ? null : request.label()));
    }

    @PostMapping("/conversations/{conversationId}/messages/{messageId}/sticker")
    public ApiResponse<PrivateStickerService.Item> collect(@PathVariable @Positive Long conversationId,
                                                           @PathVariable @Positive Long messageId) {
        return ApiResponse.success(stickers.collect(identity.messagingActor(), conversationId, messageId));
    }

    @GetMapping("/stickers/{stickerId}/image")
    public ResponseEntity<Resource> stickerImage(@PathVariable @Positive Long stickerId) {
        var image = stickers.image(identity.messagingActor(), stickerId);
        if (image == null) return ResponseEntity.notFound().cacheControl(CacheControl.noStore()).build();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate())
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(image.type())).body(image.resource());
    }

    @DeleteMapping("/stickers/{stickerId}")
    public ApiResponse<Void> removeSticker(@PathVariable @Positive Long stickerId) {
        stickers.remove(identity.messagingActor(), stickerId);
        return ApiResponse.success();
    }

    // -------------------------------------------------------------------------
    // Conversations, Contacts, Prefs, Profile Card, Read-All
    // -------------------------------------------------------------------------

    @GetMapping("/contacts")
    public ApiResponse<List<ContactItem>> contacts(@RequestParam(defaultValue = "") String keyword) {
        return ApiResponse.success(upgradeService.contacts(identity.messagingActor(), keyword));
    }

    @PostMapping("/conversations")
    public ApiResponse<PrivateConversation> createConversation(@RequestBody @Valid ConversationCreateRequest request) {
        CurrentUser currentUser = identity.messagingActor();
        return ApiResponse.success(privateMessageService.createOrGetConversation(currentUser, request.getTargetUserId()));
    }

    @GetMapping("/conversations")
    public ApiResponse<PrivateConversationPageResponse> conversations(
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "") String keyword,
            @RequestParam(defaultValue = "false") boolean unreadOnly,
            @RequestParam(defaultValue = "all") String tab) {
        CurrentUser currentUser = identity.messagingActor();
        return ApiResponse.success(upgradeService.listConversationsEnhanced(currentUser, page, size, keyword, unreadOnly, tab));
    }

    @PatchMapping("/conversations/{conversationId}/pref")
    public ApiResponse<PrivateConversationPref> updatePref(
            @PathVariable @Positive Long conversationId,
            @RequestBody ConversationPrefRequest request) {
        return ApiResponse.success(upgradeService.updatePref(identity.messagingActor(), conversationId, request));
    }

    @PostMapping("/conversations/read-all")
    public ApiResponse<Void> readAll() {
        upgradeService.markAllRead(identity.messagingActor());
        return ApiResponse.success();
    }

    @GetMapping("/conversations/{conversationId}/profile-card")
    public ApiResponse<ProfileCardView> profileCard(@PathVariable @Positive Long conversationId) {
        return ApiResponse.success(upgradeService.profileCard(identity.messagingActor(), conversationId));
    }

    // -------------------------------------------------------------------------
    // Messages, Rich Send, Nudge, Reactions, Card Action
    // -------------------------------------------------------------------------

    @GetMapping("/conversations/{conversationId}")
    public ApiResponse<PrivateMessagePageResponse> messages(
            @PathVariable @Positive(message = "会话ID必须为正数") Long conversationId,
            @RequestParam(required = false) @Positive(message = "游标消息ID必须为正数") Long beforeMessageId,
            @RequestParam(defaultValue = "30") int size) {
        CurrentUser currentUser = identity.messagingActor();
        return ApiResponse.success(privateMessageService.listMessages(currentUser, conversationId, beforeMessageId, size));
    }

    @GetMapping("/conversations/{conversationId}/messages")
    public ApiResponse<PrivateMessagePageResponse> pagedMessages(
            @PathVariable @Positive(message = "会话ID必须为正数") Long conversationId,
            @RequestParam(required = false) @Positive(message = "游标消息ID必须为正数") Long beforeMessageId,
            @RequestParam(defaultValue = "30") int size) {
        CurrentUser currentUser = identity.messagingActor();
        return ApiResponse.success(privateMessageService.listMessages(currentUser, conversationId, beforeMessageId, size));
    }

    @PostMapping("/conversations/{conversationId}/send")
    public ApiResponse<PrivateMessageSendResponse> send(@PathVariable @Positive(message = "会话ID必须为正数") Long conversationId,
                                                        @RequestBody @Valid MessageSendRequest request) {
        CurrentUser currentUser = identity.messagingActor();
        return ApiResponse.success(upgradeService.sendRich(currentUser, conversationId, request));
    }

    @PostMapping(value = "/conversations/{conversationId}/send", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ApiResponse<PrivateMessageSendResponse> upload(@PathVariable @Positive Long conversationId,
                                                          MultipartHttpServletRequest request,
                                                          @RequestParam(required = false) Long replyToMessageId) {
        var files = request.getMultiFileMap();
        if (request.getFiles("file").size() != 1 || request.getFiles("thumbnail").size() > 1
                || files.size() != (files.containsKey("thumbnail") ? 2 : 1)) {
            return new ApiResponse<>(400, "请选择一个文件", null);
        }
        return ApiResponse.success(privateMessageService.sendAttachment(
                identity.messagingActor(), conversationId, request.getFile("file"), request.getFile("thumbnail"), replyToMessageId));
    }

    @PostMapping("/conversations/{conversationId}/nudge")
    public ApiResponse<PrivateMessageSendResponse> nudge(@PathVariable @Positive Long conversationId) {
        return ApiResponse.success(upgradeService.nudge(identity.messagingActor(), conversationId));
    }

    @PutMapping("/conversations/{conversationId}/messages/{messageId}/reaction")
    public ApiResponse<List<ReactionSummary>> react(
            @PathVariable @Positive Long conversationId,
            @PathVariable @Positive Long messageId,
            @RequestBody ReactionRequest request) {
        return ApiResponse.success(upgradeService.toggleReaction(
                identity.messagingActor(), conversationId, messageId, request == null ? null : request.emoji()));
    }

    @PostMapping("/conversations/{conversationId}/messages/{messageId}/card-action")
    public ApiResponse<PrivateMessageView> cardAction(
            @PathVariable @Positive Long conversationId,
            @PathVariable @Positive Long messageId,
            @RequestBody CardActionRequest request) {
        return ApiResponse.success(upgradeService.cardAction(
                identity.messagingActor(), conversationId, messageId, request == null ? null : request.action()));
    }

    // -------------------------------------------------------------------------
    // Search, History, Context, Stars, Spark
    // -------------------------------------------------------------------------

    @GetMapping("/conversations/{conversationId}/search")
    public ResponseEntity<ApiResponse<MessageSearchPage>> searchMessages(
            @PathVariable @Positive Long conversationId,
            @RequestParam(defaultValue = "") String keyword,
            @RequestParam(defaultValue = "all") String type,
            @RequestParam(defaultValue = "all") String sender,
            @RequestParam(required = false) String dateFrom,
            @RequestParam(required = false) String dateTo,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ApiResponse.success(
                upgradeService.searchMessages(identity.messagingActor(), conversationId, keyword, type, sender, dateFrom, dateTo, page, size)));
    }

    @GetMapping("/conversations/{conversationId}/messages/{messageId}/context")
    public ResponseEntity<ApiResponse<List<PrivateMessageView>>> messageContext(
            @PathVariable @Positive Long conversationId,
            @PathVariable @Positive Long messageId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ApiResponse.success(
                upgradeService.messageContext(identity.messagingActor(), conversationId, messageId)));
    }

    // POST keeps private search terms out of address bars and normal access-log URLs; it never changes message states.
    @PostMapping("/conversations/{conversationId}/history/search")
    public ResponseEntity<ApiResponse<PrivateHistoryView.Results>> searchHistory(
            @PathVariable @Positive Long conversationId, @RequestBody PrivateHistoryView.SearchRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ApiResponse.success(
                privateMessageService.searchHistory(identity.messagingActor(), conversationId, request)));
    }

    @GetMapping("/conversations/{conversationId}/history/{messageId}")
    public ResponseEntity<ApiResponse<List<PrivateHistoryView.Hit>>> historyContext(
            @PathVariable @Positive Long conversationId, @PathVariable @Positive Long messageId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ApiResponse.success(
                privateMessageService.historyContext(identity.messagingActor(), conversationId, messageId)));
    }

    @GetMapping("/conversations/{conversationId}/spark")
    public ResponseEntity<ApiResponse<PrivateHistoryView.Spark>> spark(@PathVariable @Positive Long conversationId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ApiResponse.success(
                privateMessageService.spark(identity.messagingActor(), conversationId)));
    }

    @GetMapping("/conversations/{conversationId}/spark/detail")
    public ResponseEntity<ApiResponse<SparkDetailView>> sparkDetail(@PathVariable @Positive Long conversationId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ApiResponse.success(
                privateMessageService.sparkDetail(identity.messagingActor(), conversationId)));
    }

    @PostMapping("/conversations/{conversationId}/messages/{messageId}/star")
    public ApiResponse<Void> star(@PathVariable @Positive Long conversationId, @PathVariable @Positive Long messageId) {
        upgradeService.starMessage(identity.messagingActor(), conversationId, messageId);
        return ApiResponse.success();
    }

    @DeleteMapping("/conversations/{conversationId}/messages/{messageId}/star")
    public ApiResponse<Void> unstar(@PathVariable @Positive Long conversationId, @PathVariable @Positive Long messageId) {
        upgradeService.unstarMessage(identity.messagingActor(), conversationId, messageId);
        return ApiResponse.success();
    }

    @GetMapping("/stars")
    public ApiResponse<List<StarredMessageItem>> stars() {
        return ApiResponse.success(upgradeService.listStars(identity.messagingActor()));
    }

    // -------------------------------------------------------------------------
    // Quick Replies, Settings, Blocks, Report
    // -------------------------------------------------------------------------

    @GetMapping("/quick-replies")
    public ApiResponse<List<QuickReplyView>> quickReplies() {
        return ApiResponse.success(upgradeService.listQuickReplies(identity.messagingActor()));
    }

    @PostMapping("/quick-replies")
    public ApiResponse<QuickReplyView> addQuickReply(@RequestBody QuickReplyRequest request) {
        return ApiResponse.success(upgradeService.addQuickReply(identity.messagingActor(), request));
    }

    @DeleteMapping("/quick-replies/{replyId}")
    public ApiResponse<Void> removeQuickReply(@PathVariable @Positive Long replyId) {
        upgradeService.removeQuickReply(identity.messagingActor(), replyId);
        return ApiResponse.success();
    }

    @GetMapping("/settings")
    public ApiResponse<UserSettingView> settings() {
        return ApiResponse.success(safetyService.getSetting(identity.messagingActor()));
    }

    @PutMapping("/settings")
    public ApiResponse<UserSettingView> updateSettings(@RequestBody UserSettingRequest request) {
        return ApiResponse.success(safetyService.updateSetting(identity.messagingActor(), request));
    }

    @PostMapping("/blocks/{targetUserId}")
    public ApiResponse<Void> block(@PathVariable @Positive Long targetUserId) {
        safetyService.block(identity.messagingActor(), targetUserId);
        return ApiResponse.success();
    }

    @DeleteMapping("/blocks/{targetUserId}")
    public ApiResponse<Void> unblock(@PathVariable @Positive Long targetUserId) {
        safetyService.unblock(identity.messagingActor(), targetUserId);
        return ApiResponse.success();
    }

    @GetMapping("/blocks")
    public ApiResponse<List<BlockItem>> blocks() {
        return ApiResponse.success(safetyService.listBlocks(identity.messagingActor()));
    }

    @PostMapping("/conversations/{conversationId}/messages/{messageId}/report")
    public ApiResponse<ReportRecord> reportMessage(
            @PathVariable @Positive Long conversationId,
            @PathVariable @Positive Long messageId,
            @RequestBody(required = false) ReportMessageRequest request) {
        return ApiResponse.success(upgradeService.reportMessage(
                identity.messagingActor(), identity.current(), conversationId, messageId, request));
    }

    // -------------------------------------------------------------------------
    // Attachments, Listened, Read, Unread Count
    // -------------------------------------------------------------------------

    @GetMapping("/conversations/{conversationId}/messages/{messageId}/attachment")
    public ResponseEntity<Resource> attachment(@PathVariable @Positive Long conversationId,
                                               @PathVariable @Positive Long messageId) {
        return media(conversationId, messageId, false);
    }

    @GetMapping("/conversations/{conversationId}/messages/{messageId}/thumbnail")
    public ResponseEntity<Resource> thumbnail(@PathVariable @Positive Long conversationId,
                                              @PathVariable @Positive Long messageId) {
        return media(conversationId, messageId, true);
    }

    @GetMapping("/conversations/{conversationId}/messages/{messageId}/forward-items/{itemIndex}/attachment")
    public ResponseEntity<Resource> forwardItemAttachment(@PathVariable @Positive Long conversationId,
                                                          @PathVariable @Positive Long messageId,
                                                          @PathVariable int itemIndex) {
        var file = privateMessageService.forwardItemAttachment(identity.messagingActor(), conversationId, messageId, itemIndex);
        return streamAttachment(file);
    }

    @PostMapping("/conversations/{conversationId}/messages/{messageId}/listened")
    public ApiResponse<Void> listened(@PathVariable @Positive Long conversationId,
                                      @PathVariable @Positive Long messageId) {
        privateMessageService.markListened(identity.messagingActor(), conversationId, messageId);
        return ApiResponse.success();
    }

    private ResponseEntity<Resource> media(Long conversationId, Long messageId, boolean thumbnail) {
        var file = privateMessageService.attachment(identity.messagingActor(), conversationId, messageId, thumbnail);
        return streamAttachment(file);
    }

    private ResponseEntity<Resource> streamAttachment(PrivateMessageService.Attachment file) {
        if (file == null) {
            return ResponseEntity.notFound().cacheControl(CacheControl.noStore()).build();
        }
        boolean inline = file.type().startsWith("image/") || file.type().startsWith("video/")
                || "audio/wav".equals(file.type());
        var disposition = inline ? ContentDisposition.inline() : ContentDisposition.attachment();
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore().cachePrivate())
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.filename(file.name(), StandardCharsets.UTF_8).build().toString())
                .contentType(inline ? MediaType.parseMediaType(file.type()) : MediaType.APPLICATION_OCTET_STREAM)
                .body(file.resource());
    }

    @PostMapping("/conversations/{conversationId}/read")
    public ApiResponse<Void> read(@PathVariable @Positive(message = "会话ID必须为正数") Long conversationId,
                                  @RequestBody(required = false) @Valid PrivateConversationReadRequest request) {
        CurrentUser currentUser = identity.messagingActor();
        Long lastReadMessageId = request == null ? null : request.getLastReadMessageId();
        privateMessageService.markRead(currentUser, conversationId, lastReadMessageId);
        return ApiResponse.success();
    }

    @GetMapping("/unread-count")
    public ApiResponse<PrivateUnreadCountResponse> unreadCount() {
        CurrentUser currentUser = identity.messagingActor();
        return ApiResponse.success(new PrivateUnreadCountResponse(privateMessageService.unreadCount(currentUser)));
    }
}
