package com.skatehub.service;

import com.skatehub.dao.AdminRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.User;
import com.skatehub.util.CurrentUser;
import com.skatehub.util.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
@RequiredArgsConstructor
public class MemberIdentityService {
    private final AdminRepository admins;
    private final UserRepository users;

    // The role in SecurityContext is untouched. Only member repositories receive
    // the mapped principal, whose ID can never be an unrelated tb_user row.
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public CurrentUser current() {
        return resolve(SecurityUtils.currentUser());
    }

    @Transactional(readOnly = true)
    public CurrentUser optional() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !(authentication.getPrincipal() instanceof CurrentUser actor)) return null;
        if ("USER".equals(actor.role())) return actor;
        // No provisioning on public reads. Suspended members get no private flags.
        return "ADMIN".equals(actor.role()) ? users.findByManagedAdminId(actor.id())
                .filter(member -> "0".equals(member.getStatus()))
                .map(MemberIdentityService::asMember).orElse(null) : null;
    }

    public CurrentUser messagingActor() {
        return messagingActor(SecurityUtils.currentUser());
    }

    public CurrentUser messagingActor(CurrentUser actor) {
        if ("ADMIN".equals(actor.role())) {
            users.findByManagedAdminId(actor.id()).ifPresent(MemberIdentityService::requireActive);
        }
        // Private messaging already separates roles; do not move old conversations.
        return actor;
    }

    private CurrentUser resolve(CurrentUser actor) {
        if ("USER".equals(actor.role())) return actor;
        if (!"ADMIN".equals(actor.role())) throw new AccessDeniedException("没有会员权限");

        User member = users.findByManagedAdminId(actor.id()).orElse(null);
        if (member == null) {
            // Serialize provisioning across workers, then re-read at READ_COMMITTED.
            admins.findByIdForUpdate(actor.id()).orElseThrow(() -> new AccessDeniedException("管理员账号不存在"));
            member = users.findByManagedAdminId(actor.id()).orElseGet(() -> provision(actor.id()));
        }
        requireActive(member);
        return asMember(member);
    }

    private static CurrentUser asMember(User member) {
        return new CurrentUser(member.getUserId(), "USER", member.getUsername(), member.getTokenVersion());
    }

    private static void requireActive(User member) {
        if (!"0".equals(member.getStatus())) throw new AccessDeniedException("账号已被禁用");
    }

    private User provision(Long adminId) {
        // Before isolated member identities existed, some routes wrote bare admin IDs
        // into member tables. Do not activate any such ID as a new linked profile.
        // IDENTITY allocates a new value each time, including after a scoped deletion.
        for (;;) {
            User member = new User();
            member.setManagedAdminId(adminId);
            // An admin's login name, name and phone must never become public profile data.
            member.setUsername("滑手-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12));
            // This row is not an auth account. Both password login and USER JWT validation reject it.
            member.setPassword("!managed-admin-member");
            member.setBulletinPermission("1");
            member = users.saveAndFlush(member);
            if (!admins.existsById(member.getUserId())) return member;
            users.delete(member);
            users.flush();
        }
    }
}
