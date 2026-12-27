package com.skatehub.service;

import com.skatehub.util.CurrentUser;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.UUID;

/** Short-lived, process-local grants. A restart simply requires a new Bearer authorization. */
@Service
public class PrivateVideoGrants {
    public record Grant(CurrentUser actor, String context, String path, String fileKey, Instant until) {}

    private final LinkedHashMap<String, Grant> grants = new LinkedHashMap<>();

    public synchronized String issue(Grant grant) {
        if (grants.size() >= 4096) {
            Instant now = Instant.now();
            grants.values().removeIf(item -> !item.until().isAfter(now));
            if (grants.size() >= 4096) grants.remove(grants.keySet().iterator().next());
        }
        String key = UUID.randomUUID().toString();
        grants.put(key, grant);
        return key;
    }

    public synchronized Grant lookup(String key, String context, String path) {
        Grant grant = grants.get(key);
        if (grant == null || !grant.context().equals(context) || !grant.path().equals(path)) return null;
        if (grant.until().isAfter(Instant.now())) return grant;
        grants.remove(key);
        return null;
    }

    public synchronized void revoke(String key, CurrentUser actor, String path) {
        Grant grant = grants.get(key);
        if (grant != null && grant.path().equals(path) && grant.actor().equals(actor)) grants.remove(key);
    }
}
