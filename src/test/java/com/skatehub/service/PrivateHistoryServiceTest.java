package com.skatehub.service;

import com.skatehub.SkateHubApplication;
import com.skatehub.dao.PrivateConversationRepository;
import com.skatehub.dao.PrivateMessageRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.PrivateConversation;
import com.skatehub.pojo.PrivateMessage;
import com.skatehub.pojo.message.PrivateHistoryView;
import com.skatehub.pojo.message.PrivateMessageTime;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.context.ContextConfiguration;

import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@ContextConfiguration(classes = SkateHubApplication.class)
@DataJpaTest(properties={"spring.flyway.enabled=false","spring.jpa.hibernate.ddl-auto=create-drop"})
class PrivateHistoryServiceTest {
    @Autowired PrivateMessageRepository messages;
    @Autowired PrivateConversationRepository conversations;
    @Autowired UserRepository users;
    private final CurrentUser alice = new CurrentUser(11L,"USER","Alice");
    private final CurrentUser bob = new CurrentUser(12L,"USER","Bob");

    @Test void searchIsLiteralPagedParticipantOnlyAndNeverMarksRead() {
        var id = conversation(11L,12L);
        var outside = conversation(11L,13L);
        var now = PrivateMessageTime.now();
        for(int i=0;i<21;i++) message(id,12L,11L,"text","百分比_A_"+i,null,"NORMAL",now);
        message(id,12L,11L,"text","百分比ZA999",null,"NORMAL",now);
        message(id,12L,11L,"text","百分比_A_隐藏",null,"DELETED",now);
        var file = message(id,12L,11L,"file","[文件]","训练说明.pdf","NORMAL",now);
        var other = message(outside,13L,11L,"text","百分比_A_外部",null,"NORMAL",now);
        var service = new PrivateMessageService(conversations,messages,users,null);
        var first = service.searchHistory(alice,id,new PrivateHistoryView.SearchRequest("_A_","all",null));
        assertThat(first.list()).hasSize(20).allSatisfy(x -> {
            assertThat(x.mine()).isFalse();
            assertThat(x.preview()).startsWith("百分比_A_");
            assertThat(x.preview()).doesNotContain("隐藏","外部");
        });
        var last = service.searchHistory(alice,id,new PrivateHistoryView.SearchRequest("_A_","text",first.nextBeforeMessageId()));
        assertThat(last.list()).hasSize(1);
        assertThat(last.nextBeforeMessageId()).isNull();
        assertThat(service.searchHistory(alice,id,new PrivateHistoryView.SearchRequest("说明","file",null)).list())
                .extracting(PrivateHistoryView.Hit::preview).containsExactly("训练说明.pdf");
        assertThat(service.historyContext(alice,id,file.getMessageId())).extracting(PrivateHistoryView.Hit::messageId).contains(file.getMessageId());
        assertThatThrownBy(()->service.historyContext(alice,id, other.getMessageId())).isInstanceOf(BizException.class);
        assertThatThrownBy(()->service.searchHistory(new CurrentUser(11L,"ADMIN","Admin"),id,
                new PrivateHistoryView.SearchRequest("A","all",null))).isInstanceOf(AccessDeniedException.class);
        assertThat(messages.findById(file.getMessageId()).orElseThrow().getReadStatus()).isEqualTo("0");
    }

    @Test void sparkRequiresBothParticipantsOnEachShanghaiDayWithoutCountingRemovedMessages() {
        var id = conversation(11L,12L);
        LocalDate today = PrivateMessageTime.now().toLocalDate();
        var service = new PrivateMessageService(conversations,messages,users,null);
        message(id,11L,12L,"text","今天这一条",null,"NORMAL",today.atStartOfDay());
        message(id,12L,11L,"text","隐藏的消息",null,"DELETED",today.atStartOfDay());
        for(int ago=1;ago<=2;ago++) {
            message(id,11L,12L,"text","一",null,"NORMAL",today.minusDays(ago).atTime(23,59));
            message(id,12L,11L,"text","二",null,"NORMAL",today.minusDays(ago).atTime(8,0));
        }
        assertThat(service.spark(alice,id)).isEqualTo(new PrivateHistoryView.Spark(2,"MINE",today.minusDays(1),false));
        assertThat(service.spark(bob,id).todayState()).isEqualTo("THEIRS");
        message(id,12L,11L,"voice","[语音]",null,"NORMAL",today.atTime(0,1));
        assertThat(service.spark(alice,id)).isEqualTo(new PrivateHistoryView.Spark(3,"BOTH",today,false));
        assertThatThrownBy(()->service.spark(new CurrentUser(13L,"USER","Other"),id)).isInstanceOf(BizException.class);
    }

    private Long conversation(Long first,Long second) {
        var row = new PrivateConversation();row.setUserAId(first);row.setUserBId(second);
        return conversations.saveAndFlush(row).getConversationId();
    }

    private PrivateMessage message(Long id,Long sender,Long receiver,String type,String content,
                                   String filename,String status,LocalDateTime time) {
        var row = new PrivateMessage();row.setConversationId(id);row.setSenderId(sender);row.setReceiverId(receiver);
        row.setMessageType(type);row.setContent(content);row.setAttachmentName(filename);row.setStatus(status);row.setCreateTime(time);
        return messages.saveAndFlush(row);
    }
}
