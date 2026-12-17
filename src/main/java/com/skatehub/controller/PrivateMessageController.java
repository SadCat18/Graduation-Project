package com.skatehub.controller;

import com.skatehub.pojo.PrivateConversation;
import com.skatehub.pojo.message.ConversationCreateRequest;
import com.skatehub.pojo.message.MessageSendRequest;
import com.skatehub.pojo.message.PrivateConversationPageResponse;
import com.skatehub.pojo.message.PrivateConversationReadRequest;
import com.skatehub.pojo.message.PrivateHistoryView;
import com.skatehub.pojo.message.PrivateMessagePageResponse;
import com.skatehub.pojo.message.PrivateMessageSendResponse;
import com.skatehub.pojo.message.PrivateUnreadCountResponse;
import com.skatehub.service.PrivateMessageService;
import com.skatehub.service.PrivateStickerService;
import com.skatehub.util.ApiResponse;
import com.skatehub.util.CurrentUser;
import com.skatehub.service.MemberIdentityService;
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

import java.nio.charset.StandardCharsets;

@RestController
@PreAuthorize("hasAnyRole('USER','ADMIN')")
@RequestMapping("/api/messages")
@RequiredArgsConstructor
@Validated
public class PrivateMessageController {
    private final MemberIdentityService identity;

    private final PrivateMessageService privateMessageService;

    private final PrivateStickerService stickers;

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
            @RequestParam(defaultValue = "false") boolean unreadOnly) {
        CurrentUser currentUser = identity.messagingActor();
        return ApiResponse.success(privateMessageService.listConversations(currentUser, page, size, keyword, unreadOnly));
    }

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

    // POST keeps private search terms out of address bars and normal access-log URLs; it never changes message states.
    @PostMapping("/conversations/{conversationId}/history/search")
    public ResponseEntity<ApiResponse<PrivateHistoryView.Results>> searchHistory(
            @PathVariable @Positive Long conversationId, @RequestBody PrivateHistoryView.SearchRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ApiResponse.success(
                privateMessageService.searchHistory(identity.messagingActor(), conversationId, request)));
    }

    @GetMapping("/conversations/{conversationId}/history/{messageId}")
    public ResponseEntity<ApiResponse<java.util.List<PrivateHistoryView.Hit>>> historyContext(
            @PathVariable @Positive Long conversationId, @PathVariable @Positive Long messageId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ApiResponse.success(
                privateMessageService.historyContext(identity.messagingActor(), conversationId, messageId)));
    }

    @GetMapping("/conversations/{conversationId}/spark")
    public ResponseEntity<ApiResponse<PrivateHistoryView.Spark>> spark(@PathVariable @Positive Long conversationId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore().cachePrivate()).body(ApiResponse.success(
                privateMessageService.spark(identity.messagingActor(), conversationId)));
    }

    @PostMapping("/conversations/{conversationId}/send")
    public ApiResponse<PrivateMessageSendResponse> send(@PathVariable @Positive(message = "会话ID必须为正数") Long conversationId,
                                                        @RequestBody @Valid MessageSendRequest request) {
        CurrentUser currentUser = identity.messagingActor();
        return ApiResponse.success(privateMessageService.sendMessage(currentUser, conversationId, request));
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

    @PostMapping("/conversations/{conversationId}/messages/{messageId}/listened")
    public ApiResponse<Void> listened(@PathVariable @Positive Long conversationId,
                                     @PathVariable @Positive Long messageId) {
        privateMessageService.markListened(identity.messagingActor(), conversationId, messageId);
        return ApiResponse.success();
    }

    private ResponseEntity<Resource> media(Long conversationId, Long messageId, boolean thumbnail) {
        var file = privateMessageService.attachment(identity.messagingActor(), conversationId, messageId, thumbnail);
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
