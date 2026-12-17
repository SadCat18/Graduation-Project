package com.skatehub.service.ai;

import com.skatehub.dao.ActivityRepository;
import com.skatehub.dao.PostRepository;
import com.skatehub.dao.VideoRepository;
import com.skatehub.pojo.Video;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AiCoachContentRecommendServiceTest {
    @Test
    void recommendsMatchingBrakeLessonWithoutOllieOrUnrequestedActivities() {
        var posts = mock(PostRepository.class);
        var videos = mock(VideoRepository.class);
        var activities = mock(ActivityRepository.class);
        var service = new AiCoachContentRecommendService(posts, videos, activities);
        Video brake = new Video();
        brake.setVideoId(2L);
        brake.setTitle("脚刹和低速控板");
        Video ollie = new Video();
        ollie.setVideoId(1L);
        ollie.setTitle("Ollie 新手跳跃练习");
        when(videos.findAllByOrderByCreateTimeDesc()).thenReturn(List.of(ollie, brake));

        assertThat(service.recommendVideos("新手脚刹安排", "低速练习，不练 Ollie"))
                .extracting(item -> item.getVideoId()).containsExactly(2L);
        assertThat(service.recommendActivities("练习脚刹", "可以参加活动")).isEmpty();
        verifyNoInteractions(activities);
    }
}
