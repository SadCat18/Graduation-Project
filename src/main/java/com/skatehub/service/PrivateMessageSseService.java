package com.skatehub.service;

import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.MediaType;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Manages authenticated per-participant SSE streams for private messages.
 * Caps concurrent connections per user to prevent resource exhaustion and sends 25s heartbeats.
 */
@Service
@Slf4j
public class PrivateMessageSseService {

    static final int MAX_CONNECTIONS_PER_USER = 3;
    static final int MAX_DISPATCH_THREADS = 16;
    static final int MAX_DISPATCH_QUEUE = 512;
    private static final long POST_COMMIT_WAIT_MS = 200L;
    private static final long EMITTER_TIMEOUT_MS = 30L * 60 * 1000;
    private static final long TYPING_THROTTLE_MS = 2_000L;

    private final ConcurrentHashMap<Long, Deque<SseEmitter>> emitters = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> typingSentAt = new ConcurrentHashMap<>();
    private final AtomicInteger threadSeq = new AtomicInteger(1);
    private final AtomicLong droppedEvents = new AtomicLong(0);
    private final ExecutorService dispatchExecutor = new ThreadPoolExecutor(
            2,
            MAX_DISPATCH_THREADS,
            60L,
            TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(MAX_DISPATCH_QUEUE),
            r -> {
                Thread t = new Thread(r, "pm-sse-dispatch-" + threadSeq.getAndIncrement());
                t.setDaemon(true);
                return t;
            },
            (r, executor) -> {
                if (r instanceof java.util.concurrent.Future<?> task) task.cancel(false);
                long count = droppedEvents.incrementAndGet();
                log.warn("SSE dispatch queue saturated (dropped={}), client will reconcile via polling", count);
            }
    );

    @PreDestroy
    public void shutdown() {
        dispatchExecutor.shutdownNow();
    }

    public long getDroppedEventsCount() {
        return droppedEvents.get();
    }

    public SseEmitter subscribe(Long participantKey) {
        SseEmitter emitter = new SseEmitter(EMITTER_TIMEOUT_MS);
        Deque<SseEmitter> queue = emitters.computeIfAbsent(participantKey, k -> new ConcurrentLinkedDeque<>());
        queue.addLast(emitter);
        while (queue.size() > MAX_CONNECTIONS_PER_USER) {
            SseEmitter oldest = queue.pollFirst();
            if (oldest != null && oldest != emitter) {
                try {
                    oldest.complete();
                } catch (Exception ignored) {
                }
            }
        }
        Runnable cleanup = () -> remove(participantKey, emitter);
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);
        emitter.onError(ex -> cleanup.run());
        sendSafe(participantKey, emitter, "connected", Map.of("ok", true));
        return emitter;
    }

    public int activeConnectionCount(Long participantKey) {
        Deque<SseEmitter> queue = emitters.get(participantKey);
        return queue == null ? 0 : queue.size();
    }

    /**
     * Publishes an SSE event strictly after the surrounding database transaction commits.
     * Rolled-back transactions emit zero notifications; outside a transaction it publishes immediately.
     */
    public void publishAfterCommit(Long participantKey, String eventName, Object payload) {
        if (participantKey == null) return;
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    Deque<SseEmitter> active = emitters.get(participantKey);
                    if (active == null || active.isEmpty()) return;
                    try {
                        dispatchExecutor.submit(() -> publish(participantKey, eventName, payload))
                                .get(POST_COMMIT_WAIT_MS, TimeUnit.MILLISECONDS);
                    } catch (Exception ex) {
                        log.debug("SSE post-commit dispatch timed out or rejected: {}", ex.getMessage());
                    }
                }
            });
            return;
        }
        publish(participantKey, eventName, payload);
    }

    public void publish(Long participantKey, String eventName, Object payload) {
        if (participantKey == null) return;
        Deque<SseEmitter> queue = emitters.get(participantKey);
        if (queue == null || queue.isEmpty()) return;
        for (SseEmitter emitter : queue) {
            sendSafe(participantKey, emitter, eventName, payload);
        }
    }

    public void publishTyping(Long conversationId, Long senderKey, Long targetKey) {
        long now = System.currentTimeMillis();
        String throttleKey = conversationId + ":" + senderKey;
        Long prev = typingSentAt.get(throttleKey);
        if (prev != null && now - prev < TYPING_THROTTLE_MS) {
            return;
        }
        typingSentAt.put(throttleKey, now);
        publish(targetKey, "conversation.typing", Map.of(
                "conversationId", conversationId,
                "senderId", Math.abs(senderKey),
                "ttlMs", 5000
        ));
    }

    @Scheduled(fixedDelay = 25_000L, initialDelay = 25_000L)
    public void heartbeat() {
        long now = System.currentTimeMillis();
        typingSentAt.entrySet().removeIf(e -> now - e.getValue() > 60_000L);
        emitters.forEach((key, queue) -> {
            for (SseEmitter emitter : queue) {
                sendSafe(key, emitter, "ping", Map.of("ts", now));
            }
        });
    }

    private void sendSafe(Long participantKey, SseEmitter emitter, String eventName, Object payload) {
        try {
            emitter.send(SseEmitter.event()
                    .name(eventName)
                    .data(payload, MediaType.APPLICATION_JSON));
        } catch (IOException | IllegalStateException ex) {
            remove(participantKey, emitter);
            try {
                emitter.complete();
            } catch (Exception ignored) {
            }
        }
    }

    private void remove(Long participantKey, SseEmitter emitter) {
        emitters.computeIfPresent(participantKey, (k, queue) -> {
            queue.remove(emitter);
            return queue.isEmpty() ? null : queue;
        });
    }
}
