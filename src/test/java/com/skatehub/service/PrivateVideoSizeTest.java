package com.skatehub.service;

import com.skatehub.pojo.PrivateMessage;
import com.skatehub.util.BizException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.spy;

class PrivateVideoSizeTest {
    private static MockMultipartFile video(long size) {
        return new MockMultipartFile("file", "clip.mp4", "video/mp4", new byte[]{1}) {
            @Override public long getSize() { return size; }
        };
    }

    @Test
    void privateVideoAcceptsTwoGiBWithoutNarrowing() {
        var storage = spy(new PrivateAttachmentStorage(""));
        var file = video(2_147_483_648L);
        doReturn("stored").when(storage).save(file, file.getSize(), "video/mp4", "mp4");
        var message = new PrivateMessage();
        storage.store(file, message);
        assertThat(message.getAttachmentSize()).isEqualTo(2_147_483_648L);
        assertThat(message.getMessageType()).isEqualTo("video");
        assertThat(message.getAttachmentKey()).isEqualTo("stored");
    }

    @Test
    void rejectsOneByteOverEachVideoLimit() {
        var storage = new PrivateAttachmentStorage("");
        assertThatThrownBy(() -> storage.store(video(2_147_483_649L), new PrivateMessage()))
                .isInstanceOf(BizException.class).hasMessageContaining("2 GiB");
        assertThatThrownBy(() -> new FileStorageService().storeVideo(video(300L * 1024 * 1024 + 1)))
                .isInstanceOf(BizException.class).hasMessageContaining("大小超出限制");
    }
}
