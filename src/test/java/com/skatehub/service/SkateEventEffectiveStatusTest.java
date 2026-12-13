package com.skatehub.service;

import com.skatehub.SkateHubApplication;
import com.skatehub.dao.SkateEventRepository;
import com.skatehub.pojo.skate.SkateEvent;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.test.context.ContextConfiguration;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

@ContextConfiguration(classes = SkateHubApplication.class)
@DataJpaTest(properties = {"spring.flyway.enabled=false", "spring.jpa.hibernate.ddl-auto=create-drop"})
class SkateEventEffectiveStatusTest {
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 12, 13, 12, 0);
    @Autowired private SkateEventRepository events;

    @Test
    void derivedPhaseMatchesSqlFilterBeforeCountingAndPaging() {
        SkateEvent past = save("past open flag", "SIGNUP_OPEN", -3, -2, -4, -3);
        SkateEvent manualEnded = save("manual close", "ENDED", 3, 4, -1, 2);
        SkateEvent ongoing = save("start boundary", "SIGNUP_OPEN", 0, 2, -2, 1);
        SkateEvent closed = save("signups closed", "SIGNUP_OPEN", 1, 2, -2, -1);
        SkateEvent future = save("signups pending", "SIGNUP_OPEN", 4, 5, 1, 3);
        SkateEvent open = save("signup deadline inclusive", "SIGNUP_OPEN", 2, 3, -1, 0);

        var first = events.findAll((root, q, cb) -> cb.equal(
                        SkateEventService.effectiveStatusExpression(root, cb, NOW), "ENDED"),
                PageRequest.of(0, 1, Sort.by("startTime", "eventId")));
        assertThat(first.getTotalElements()).isEqualTo(2);
        assertThat(first.getContent()).extracting(SkateEvent::getEventId).containsExactly(past.getEventId());
        var second = events.findAll((root, q, cb) -> cb.equal(
                        SkateEventService.effectiveStatusExpression(root, cb, NOW), "ENDED"),
                PageRequest.of(1, 1, Sort.by("startTime", "eventId")));
        assertThat(second.getContent()).extracting(SkateEvent::getEventId).containsExactly(manualEnded.getEventId());

        assertPhase(ongoing, "ONGOING");
        assertPhase(closed, "SIGNUP_CLOSED");
        assertPhase(future, "NOT_STARTED");
        assertPhase(open, "SIGNUP_OPEN");
    }

    private void assertPhase(SkateEvent event, String phase) {
        assertThat(SkateEventService.effectiveStatus(event, NOW)).isEqualTo(phase);
        assertThat(events.findAll((root, q, cb) -> cb.equal(
                SkateEventService.effectiveStatusExpression(root, cb, NOW), phase)))
                .extracting(SkateEvent::getEventId).containsExactly(event.getEventId());
    }

    private SkateEvent save(String title, String status, int start, int end, int opens, int closes) {
        SkateEvent event = new SkateEvent();
        event.setEventTitle(title);
        event.setStatus(status);
        event.setStartTime(NOW.plusHours(start));
        event.setEndTime(NOW.plusHours(end));
        event.setSignupStartTime(NOW.plusHours(opens));
        event.setSignupEndTime(NOW.plusHours(closes));
        return events.saveAndFlush(event);
    }
}
