package com.skatehub.controller;

import com.skatehub.service.MemberIdentityService;
import com.skatehub.service.PrivateMessageService;
import com.skatehub.service.PrivateMessageService.Attachment;
import com.skatehub.service.PrivateVideoGrants;
import com.skatehub.service.PrivateVideoGrants.Grant;
import com.skatehub.util.ApiResponse;
import com.skatehub.util.CurrentUser;
import com.skatehub.util.JwtAuthenticationFilter;
import com.skatehub.util.JwtTokenService;
import com.skatehub.util.SecurityUtils;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.apache.catalina.connector.ClientAbortException;
import org.springframework.core.io.Resource;
import org.springframework.http.*;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Set;

@RestController
@RequestMapping("/api/messages/conversations/{cid}/messages/{mid}/video")
@RequiredArgsConstructor
public class PrivateVideoController {
    private static final String COOKIE = "pm_video";
    private final PrivateMessageService messages;
    private final MemberIdentityService identity;
    private final PrivateVideoGrants grants;
    private final JwtTokenService tokens;
    private final JwtAuthenticationFilter accounts;

    public record Access(String url, String downloadUrl, long expiresInSeconds) {}

    @PostMapping
    @PreAuthorize("hasAnyRole('USER','ADMIN')")
    public ResponseEntity<?> authorize(@PathVariable long cid, @PathVariable long mid,
            @CookieValue(value = "pm_video_context", defaultValue = "") String context,
            @CookieValue(value = COOKIE, required = false) String old, HttpServletRequest request) {
        if (!context.matches("[0-9a-f]{32}")) return ResponseEntity.badRequest().build();
        CurrentUser actor = identity.messagingActor();
        Attachment video = video(actor, cid, mid);
        if (video == null) return ResponseEntity.notFound().build();
        String path = path(cid, mid);
        Instant now = Instant.now();
        long seconds;
        try {
            String bearer = request.getHeader(HttpHeaders.AUTHORIZATION);
            if (bearer == null || !bearer.startsWith("Bearer ")) return ResponseEntity.status(401).build();
            seconds = Math.min(300, tokens.expiresAt(bearer.substring(7)).getEpochSecond() - now.getEpochSecond());
        } catch (io.jsonwebtoken.JwtException expired) {
            return ResponseEntity.status(401).build();
        }
        if (seconds <= 0) return ResponseEntity.status(401).build();
        grants.revoke(old, actor, path);
        String key = grants.issue(new Grant(actor, context, path, video.resource().getFilename(),
                Instant.ofEpochSecond(now.getEpochSecond() + seconds)));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header(HttpHeaders.SET_COOKIE, cookie(request, path, key, seconds))
                .body(ApiResponse.success(new Access(path, path + "?download=true", seconds)));
    }

    @DeleteMapping
    @PreAuthorize("hasAnyRole('USER','ADMIN')")
    public ResponseEntity<?> close(@PathVariable long cid, @PathVariable long mid,
            @CookieValue(value = COOKIE, required = false) String key, HttpServletRequest request) {
        String path = path(cid, mid);
        grants.revoke(key, SecurityUtils.currentUser(), path);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header(HttpHeaders.SET_COOKIE, cookie(request, path, "", 0)).body(ApiResponse.success());
    }

    // Never populate the security context from a media cookie.
    @GetMapping
    public ResponseEntity<Resource> read(@PathVariable long cid, @PathVariable long mid,
            @CookieValue(value = COOKIE, required = false) String key,
            @CookieValue(value = "pm_video_context", required = false) String context,
            @RequestParam(defaultValue = "false") boolean download, HttpServletRequest request,
            Authentication authentication) throws IOException {
        Grant grant = grants.lookup(key, context, path(cid, mid));
        if (grant == null || !accounts.isAccountActive(grant.actor())
                || (authentication != null && !grant.actor().equals(authentication.getPrincipal()))) {
            return ResponseEntity.status(401).cacheControl(CacheControl.noStore()).build();
        }
        Attachment video = video(identity.messagingActor(grant.actor()), cid, mid);
        if (video == null || !grant.fileKey().equals(video.resource().getFilename())) {
            return ResponseEntity.notFound().cacheControl(CacheControl.noStore()).build();
        }
        var disposition = download ? ContentDisposition.attachment() : ContentDisposition.inline();
        var headers = new HttpHeaders();
        headers.setCacheControl(CacheControl.noStore().cachePrivate());
        headers.set(HttpHeaders.ACCEPT_RANGES, "bytes");
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Cross-Origin-Resource-Policy", "same-origin");
        headers.setContentDisposition(disposition.filename(video.name(), StandardCharsets.UTF_8).build());
        headers.setContentType(MediaType.parseMediaType(video.type()));
        long size = video.resource().contentLength();
        String range = request.getHeader(HttpHeaders.RANGE);
        boolean head = "HEAD".equals(request.getMethod());
        if (range != null) {
            try {
                var ranges = HttpRange.parseRanges(range);
                if (ranges.size() != 1) throw new IllegalArgumentException();
                var region = ranges.get(0).toResourceRegion(video.resource());
                if (head) {
                    long start = region.getPosition();
                    headers.set(HttpHeaders.CONTENT_RANGE, "bytes " + start + "-" + (start + region.getCount() - 1) + "/" + size);
                    return ResponseEntity.status(206).headers(headers).contentLength(region.getCount()).build();
                }
            } catch (IllegalArgumentException invalid) {
                return ResponseEntity.status(416).headers(headers)
                        .header(HttpHeaders.CONTENT_RANGE, "bytes */" + size).contentLength(0).build();
            }
        }
        if (head) return ResponseEntity.ok().headers(headers).contentLength(size).build();
        // Spring MVC streams a ResourceRegion for GET with Range, without materializing the file.
        return ResponseEntity.ok().headers(headers).body(video.resource());
    }

    // Spring also matches this Tomcat cause inside AsyncRequestNotUsableException.
    @ExceptionHandler(ClientAbortException.class)
    public void clientDisconnected(Exception failure, HttpServletRequest request, HttpServletResponse response) throws Exception {
        if (!response.isCommitted() || !"GET".equals(request.getMethod())) throw failure;
    }

    private Attachment video(CurrentUser actor, long cid, long mid) {
        Attachment file = messages.attachment(actor, cid, mid, false);
        return file != null && "video".equals(file.messageType()) && file.type().startsWith("video/") ? file : null;
    }

    private static String path(long cid, long mid) {
        return "/api/messages/conversations/" + cid + "/messages/" + mid + "/video";
    }

    private static String cookie(HttpServletRequest request, String path, String value, long seconds) {
        boolean local = Set.of("localhost", "127.0.0.1", "[::1]").contains(request.getServerName());
        return ResponseCookie.from(COOKIE, value).path(path).httpOnly(true).sameSite("Strict")
                .secure(!local || request.isSecure() || "https".equalsIgnoreCase(request.getHeader("X-Forwarded-Proto")))
                .maxAge(seconds).build().toString();
    }
}
