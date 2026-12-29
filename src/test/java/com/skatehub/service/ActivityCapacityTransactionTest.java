package com.skatehub.service;

import com.skatehub.SkateHubApplication;
import com.skatehub.dao.ActivityRepository;
import com.skatehub.dao.ActivitySignRepository;
import com.skatehub.pojo.Activity;
import com.skatehub.pojo.ActivitySign;
import com.skatehub.util.ActivityStatus;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;

@ContextConfiguration(classes = SkateHubApplication.class)
@DataJpaTest(showSql = false, properties = {"spring.flyway.enabled=false", "spring.jpa.hibernate.ddl-auto=create-drop"})
@Import({ActivityService.class, MessageNotifyService.class})
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class ActivityCapacityTransactionTest {
    private static final CurrentUser OWNER = new CurrentUser(7L, "USER", "owner");
    private static final CurrentUser MEMBER = new CurrentUser(8L, "USER", "member");
    private static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");

    @Autowired ActivityService service;
    @Autowired ActivityRepository activities;
    @Autowired ActivitySignRepository signs;
    @Autowired JdbcTemplate db;
    @SpyBean MessageNotifyService notifications;
    @MockBean UserGrowthService growth;

    @Test
    void onlyOneOfTwoPendingApplicantsGetsLastSeat() throws Exception {
        long id = activity(10, 9);
        for (long user = 20; user < 29; user++) sign(id, user, "1");
        long first = sign(id, 8, "0");
        long second = sign(id, 9, "0");
        assertThat(race(() -> approve(id, first), () -> approve(id, second)))
                .containsExactlyInAnyOrder("ok", "活动名额已满，无法继续通过");
        assertThat(signs.countByActivityIdAndSignStatus(id, "0")).isOne();
        check(id, 10, ActivityStatus.FULL, 1);
    }

    @Test
    void concurrentAndSequentialRetriesDoNotNotifyTwice() throws Exception {
        long id = activity(1, 0);
        long sign = sign(id, 8, "0");
        assertThat(race(() -> approve(id, sign), () -> approve(id, sign))).containsOnly("ok");
        approve(id, sign);
        check(id, 1, ActivityStatus.FULL, 1);
    }

    @Test
    void closeAndReviewSerializeAndClosedActivityStaysClosed() throws Exception {
        long id = activity(2, 0);
        long sign = sign(id, 8, "0");
        var results = race(() -> approve(id, sign), () -> service.closeSignup(OWNER, id));
        assertThat(results.get(1)).isEqualTo("ok");
        assertThat(results.get(0)).isIn("ok", "活动已关闭或已过期，无法处理报名");
        int approved = results.get(0).equals("ok") ? 1 : 0;
        assertThatThrownBy(() -> approve(id, sign)).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> service.review(id, "1")).isInstanceOf(BizException.class);
        check(id, approved, ActivityStatus.ENDED, approved);
    }

    @Test
    void realCountOverridesDriftAndWithdrawalCannotBeUndoneByStaleApproval() {
        long id = activity(1, 0);
        long approved = sign(id, 8, "1");
        long pending = sign(id, 9, "0");
        assertThatThrownBy(() -> approve(id, pending)).hasMessage("活动名额已满，无法继续通过");
        service.updateStatus(id, ActivityStatus.SIGNUP_OPEN);
        check(id, 1, ActivityStatus.FULL, 0);
        service.cancelMySign(MEMBER, id);
        assertThatThrownBy(() -> approve(id, approved)).isInstanceOf(BizException.class);
        check(id, 0, ActivityStatus.SIGNUP_OPEN, 0);
        approve(id, pending);
        service.updateStatus(id, ActivityStatus.CANCELED);
        assertThatThrownBy(() -> service.cancelMySign(new CurrentUser(9L, "USER", "other"), id))
                .isInstanceOf(BizException.class);
        assertThatThrownBy(() -> service.updateStatus(id, ActivityStatus.SIGNUP_OPEN)).isInstanceOf(BizException.class);
        check(id, 1, ActivityStatus.CANCELED, 1);
    }

    @Test
    void beijingDeadlineBlocksApprovalAndWithdrawalWithoutChangingRows() {
        long id = activity(2, 1);
        sign(id, 8, "1");
        long pending = sign(id, 9, "0");
        Activity expired = activities.findById(id).orElseThrow();
        expired.setActivityTime(LocalDateTime.now(BEIJING).minusMinutes(1));
        activities.save(expired);
        assertThatThrownBy(() -> approve(id, pending)).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> service.cancelMySign(MEMBER, id)).isInstanceOf(BizException.class);
        check(id, 1, ActivityStatus.SIGNUP_OPEN, 0);
    }

    @Test
    void wrongOwnerWrongActivityAndFailureAfterNoticeCannotLeavePartialWrites() {
        long id = activity(1, 0);
        long other = activity(1, 0);
        long sign = sign(id, 8, "0");
        assertThatThrownBy(() -> service.updateSignStatus(MEMBER, id, sign, "1")).hasMessage("无权处理报名");
        assertThatThrownBy(() -> approve(other, sign)).hasMessage("报名记录不存在");
        check(other, 0, ActivityStatus.SIGNUP_OPEN, 0);
        check(id, 0, ActivityStatus.SIGNUP_OPEN, 0);
        doAnswer(call -> {
            call.callRealMethod();
            assertThat(notices(id)).isOne();
            throw new IllegalStateException("after notification");
        }).when(notifications).send(eq(8L), eq("ACTIVITY"), anyString(), eq("ACTIVITY"), eq(id));
        assertThatThrownBy(() -> approve(id, sign)).hasMessage("after notification");
        assertThat(signs.findById(sign).orElseThrow().getSignStatus()).isEqualTo("0");
        check(id, 0, ActivityStatus.SIGNUP_OPEN, 0);
    }

    private long activity(int max, int count) {
        Activity a = new Activity();
        a.setTitle("test");
        a.setUserId(OWNER.id());
        a.setReviewStatus("1");
        a.setActivityStatus(ActivityStatus.SIGNUP_OPEN);
        a.setStatus(ActivityStatus.SIGNUP_OPEN);
        a.setMaxNum(max);
        a.setSignNum(count);
        a.setActivityTime(LocalDateTime.now(BEIJING).plusMinutes(30));
        return activities.save(a).getActivityId();
    }

    private long sign(long id, long user, String status) {
        ActivitySign s = new ActivitySign();
        s.setActivityId(id);
        s.setUserId(user);
        s.setSignStatus(status);
        return signs.save(s).getSignId();
    }

    private void approve(long id, long sign) {
        service.updateSignStatus(OWNER, id, sign, "1");
    }

    private int notices(long id) {
        return db.queryForObject("select count(*) from tb_message where target_type='ACTIVITY' and target_id=?",
                Integer.class, id);
    }

    private void check(long id, int approved, String status, int messages) {
        Activity a = activities.findById(id).orElseThrow();
        assertThat(a.getSignNum()).isEqualTo(approved);
        assertThat(signs.countByActivityIdAndSignStatus(id, "1")).isEqualTo(approved);
        assertThat(a.getActivityStatus()).isEqualTo(status);
        assertThat(a.getStatus()).isEqualTo(status);
        assertThat(notices(id)).isEqualTo(messages);
    }

    private List<String> race(Runnable first, Runnable second) throws Exception {
        var barrier = new CyclicBarrier(2);
        var pool = Executors.newFixedThreadPool(2);
        try {
            var a = pool.submit(worker(barrier, first));
            var b = pool.submit(worker(barrier, second));
            return List.of(a.get(10, TimeUnit.SECONDS), b.get(10, TimeUnit.SECONDS));
        } finally {
            pool.shutdownNow();
        }
    }

    private Callable<String> worker(CyclicBarrier barrier, Runnable action) {
        return () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                action.run();
                return "ok";
            } catch (BizException ex) {
                return ex.getMessage();
            }
        };
    }
}
