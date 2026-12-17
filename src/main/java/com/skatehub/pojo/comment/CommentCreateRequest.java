package com.skatehub.pojo.comment;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class CommentCreateRequest {

    public static final int MAX_CONTENT_LENGTH = 500;
    public static final String LENGTH_ERROR = "评论内容长度不能超过 500";

    @NotBlank(message = "评论内容不能为空")
    @Size(max = MAX_CONTENT_LENGTH, message = LENGTH_ERROR)
    private String content;

    @PositiveOrZero(message = "父评论ID不能为负数")
    private Long parentId = 0L;

    @PositiveOrZero(message = "被回复用户ID不能为负数")
    private Long replyToUserId;

    @Positive(message = "被回复评论ID必须为正数")
    private Long replyToCommentId;
}
