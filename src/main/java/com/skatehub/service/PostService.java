package com.skatehub.service;

import com.skatehub.dao.CommentRepository;
import com.skatehub.dao.InteractionRepository;
import com.skatehub.dao.PostRepository;
import com.skatehub.dao.SkateEquipmentRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.event.GrowthActionCompletedEvent;
import com.skatehub.pojo.Comment;
import com.skatehub.pojo.Interaction;
import com.skatehub.pojo.Post;
import com.skatehub.pojo.User;
import com.skatehub.pojo.comment.CommentCreateRequest;
import com.skatehub.pojo.post.PostCreateRequest;
import com.skatehub.pojo.post.PostUpdateRequest;
import com.skatehub.pojo.skate.SkateEquipment;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import com.skatehub.util.InputValidator;
import com.skatehub.util.PageResult;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Pattern;

@Service
public class PostService {

    private static final Set<String> PUBLIC_SORTS = Set.of("latest", "hot", "likes", "comments");
    private static final Pattern EDITED_CATEGORY = Pattern.compile("^[\\p{IsHan}A-Za-z0-9_\\-\\s]*$");

    private final PostRepository postRepository;
    private final CommentRepository commentRepository;
    private final UserRepository userRepository;
    private final SkateEquipmentRepository equipmentRepository;
    private final InteractionRepository interactionRepository;
    private final MessageNotifyService messageNotifyService;
    private final UserGrowthService userGrowthService;
    private final ApplicationEventPublisher eventPublisher;
    private final ModerationRuleService moderationRuleService;

    public PostService(PostRepository postRepository,
                       CommentRepository commentRepository,
                       UserRepository userRepository,
                       SkateEquipmentRepository equipmentRepository,
                       InteractionRepository interactionRepository,
                       MessageNotifyService messageNotifyService,
                       UserGrowthService userGrowthService,
                       ApplicationEventPublisher eventPublisher,
                       ModerationRuleService moderationRuleService) {
        this.postRepository = postRepository;
        this.commentRepository = commentRepository;
        this.userRepository = userRepository;
        this.equipmentRepository = equipmentRepository;
        this.interactionRepository = interactionRepository;
        this.messageNotifyService = messageNotifyService;
        this.userGrowthService = userGrowthService;
        this.eventPublisher = eventPublisher;
        this.moderationRuleService = moderationRuleService;
    }

    public Map<String,Object> categories() {
        var existing=postRepository.findPublicCategories().stream().filter(v->v!=null&&!v.isBlank()).distinct().sorted().toList();
        var themes=com.skatehub.util.PostCategoryOptions.CREATE;
        var aliases=com.skatehub.util.PostCategoryOptions.ALIASES;
        Map<String,String> groups=new java.util.LinkedHashMap<>();
        existing.stream().filter(v->!themes.contains(v)&&!aliases.containsKey(v)).forEach(v->groups.put(v,com.skatehub.util.PostCategoryOptions.group(v)));
        var options=themes.stream().map(v->Map.of("key",v,"label",v)).toList();
        return Map.of("filterOptions",options,"createOptions",options,"aliasMap",aliases,"groupMap",groups,
            "legacyFilterOptions",groups.keySet().stream().map(v->Map.of("key",v,"label",v)).toList(),"fallbackGroup",com.skatehub.util.PostCategoryOptions.FALLBACK);
    }

    public PageResult<Map<String, Object>> list(String keyword, String category, String sort, Integer page, Integer size) {
        return list(keyword, category, sort, page, size, null);
    }

    public PageResult<Map<String, Object>> list(String keyword, String category, String sort, Integer page, Integer size, Long equipmentId) {
        int currentPage = InputValidator.page(page);
        int currentSize = InputValidator.size(size);
        if (equipmentId != null) InputValidator.positiveId(equipmentId, "装备编号");
        String normalizedKeyword = keyword == null ? "" : InputValidator.likeKeyword(keyword, 50, "搜索关键词");
        String normalizedCategory = category == null ? "" : InputValidator.optionalSimpleText(category, 30, "分类");
        String normalizedSort = InputValidator.optionalAllowed(sort, PUBLIC_SORTS, "latest", "排序方式");
        PageRequest pageRequest = PageRequest.of(currentPage - 1, currentSize);
        Page<Post> postPage = postRepository.searchPublicPosts(
                normalizedKeyword,
                normalizedCategory,
                normalizedSort,
                equipmentId,
                pageRequest
        );
        List<Post> posts = postPage.getContent();
        Map<Long, String> equipmentNames = publishedEquipmentNames(posts);
        Map<Long, Long> commentCounts = commentCountsByPostIds(posts);
        Map<Long, User> authors = authorsByUserIds(posts);
        List<Map<String, Object>> list = posts.stream()
                .map(post -> toPostVO(post, equipmentNames, commentCounts, authors))
                .toList();
        return new PageResult<>(postPage.getTotalElements(), list);
    }

    public Map<String, Object> detail(Long postId) {
        InputValidator.positiveId(postId, "帖子ID");
        Post post = getPost(postId);
        List<Post> single = List.of(post);
        return toPostVO(post, publishedEquipmentNames(single), commentCountsByPostIds(single), authorsByUserIds(single));
    }

    @Transactional
    public Post create(CurrentUser currentUser, PostCreateRequest request) {
        Long currentUserId = requireCurrentUserId(currentUser);
        moderationRuleService.assertPublishable("POST", request.getTitle(), request.getContent());
        Post post = new Post();
        post.setUserId(currentUserId);
        post.setTitle(request.getTitle());
        post.setContent(request.getContent());
        post.setImages(request.getImages());
        post.setCategory(request.getCategory());
        post.setEquipmentId(attachableEquipment(request.getEquipmentId()));
        Post saved = postRepository.save(post);
        userGrowthService.grantExp(currentUserId, "POST_CREATE", "POST", saved.getPostId(), 20);
        eventPublisher.publishEvent(new GrowthActionCompletedEvent(currentUserId, "POST_CREATE"));
        return saved;
    }

    @Transactional
    public Post update(CurrentUser currentUser, Long postId, PostUpdateRequest request) {
        InputValidator.positiveId(postId, "帖子ID");
        Long currentUserId = requireCurrentUserId(currentUser);
        Post post = getPost(postId);
        if (!post.getUserId().equals(currentUserId)) {
            throw new BizException("只能编辑自己发布的帖子");
        }
        String category = request.getCategory();
        if (!Objects.equals(category, post.getCategory()) && category != null && !EDITED_CATEGORY.matcher(category).matches()) {
            throw new BizException("分类格式不合法");
        }
        // A historical short or empty body may be kept while correcting a different field.
        moderationRuleService.assertPublishable("POST", request.getTitle(), request.getContent(),
                Objects.equals(request.getContent(), post.getContent()));
        if (request.isEquipmentIdSpecified() && !Objects.equals(request.getEquipmentId(), post.getEquipmentId())) {
            post.setEquipmentId(attachableEquipment(request.getEquipmentId()));
        }
        post.setTitle(request.getTitle());
        post.setContent(request.getContent());
        post.setImages(request.getImages());
        post.setCategory(request.getCategory());
        return postRepository.save(post);
    }

    private Long attachableEquipment(Long equipmentId) {
        if (equipmentId == null) return null;
        InputValidator.positiveId(equipmentId, "装备编号");
        return equipmentRepository.findByEquipmentIdAndStatus(equipmentId, "1")
                .map(SkateEquipment::getEquipmentId)
                .orElseThrow(() -> new BizException("该装备已下架或不存在，请换一个或移除关联。"));
    }

    private Map<Long, String> publishedEquipmentNames(List<Post> posts) {
        List<Long> ids = posts.stream().map(Post::getEquipmentId).filter(Objects::nonNull).distinct().toList();
        Map<Long, String> names = new HashMap<>();
        if (!ids.isEmpty()) {
            equipmentRepository.findAllById(ids).stream().filter(item -> "1".equals(item.getStatus()))
                    .forEach(item -> names.put(item.getEquipmentId(), item.getEquipmentName()));
        }
        return names;
    }

    public void delete(CurrentUser currentUser, Long postId, boolean isAdmin) {
        InputValidator.positiveId(postId, "帖子ID");
        Long currentUserId = requireCurrentUserId(currentUser);
        boolean adminMode = requireAdminModeIfRequested(currentUser, isAdmin);
        Post post = getPost(postId);
        if (!adminMode && !post.getUserId().equals(currentUserId)) {
            throw new BizException("无权删除该帖子");
        }
        postRepository.delete(post);
    }

    public List<Map<String, Object>> comments(Long postId) {
        InputValidator.positiveId(postId, "帖子ID");
        getPost(postId);
        List<Comment> roots = commentRepository.findByPostIdAndParentIdOrderByCreateTimeAsc(postId, 0L);
        List<Comment> replies = commentRepository.findByPostIdAndParentIdNotOrderByCreateTimeAsc(postId, 0L);
        Map<Long, Comment> rows = new HashMap<>();
        roots.forEach(comment -> rows.put(comment.getCommentId(), comment));
        replies.forEach(comment -> rows.put(comment.getCommentId(), comment));
        Map<Long, List<Comment>> repliesByParent = new HashMap<>();
        for (Comment reply : replies) {
            Comment root = threadRoot(reply, postId, rows::get);
            if (root != null) repliesByParent.computeIfAbsent(root.getCommentId(), ignored -> new ArrayList<>()).add(reply);
        }
        return roots.stream()
                .map(comment -> toCommentVO(comment, repliesByParent.getOrDefault(comment.getCommentId(), List.of())))
                .toList();
    }

    @Transactional
    public Comment addComment(CurrentUser currentUser, Long postId, CommentCreateRequest request) {
        InputValidator.positiveId(postId, "帖子ID");
        Long currentUserId = requireCurrentUserId(currentUser);
        Post post = getPost(postId);
        if (request.getContent() != null && request.getContent().length() > CommentCreateRequest.MAX_CONTENT_LENGTH) {
            throw new BizException(CommentCreateRequest.LENGTH_ERROR);
        }
        long parentId = request.getParentId() == null ? 0L : request.getParentId();
        Comment target = null;
        Comment root = null;
        if (parentId > 0) {
            Comment parent = commentRepository.findById(parentId).orElseThrow(() -> new BizException("父评论不存在"));
            root = threadRoot(parent, postId, this::findComment);
            if (root == null) throw new BizException("这条评论已不在当前讨论中。");
            Long targetId = request.getReplyToCommentId();
            target = targetId == null || targetId.equals(parent.getCommentId()) ? parent : findComment(targetId);
            Comment targetRoot = target == parent ? root : threadRoot(target, postId, this::findComment);
            if (targetRoot == null || !root.getCommentId().equals(targetRoot.getCommentId())
                    || request.getReplyToUserId() != null && !request.getReplyToUserId().equals(target.getUserId())) {
                throw new BizException("回复对象已变化，请重新选择要回复的评论。");
            }
        } else if (request.getReplyToCommentId() != null || request.getReplyToUserId() != null) {
            throw new BizException("请从要回复的评论发起回复。");
        }
        moderationRuleService.assertPublishable("COMMENT", "评论", request.getContent());
        Comment comment = new Comment();
        comment.setPostId(postId);
        comment.setUserId(currentUserId);
        comment.setParentId(root == null ? 0L : root.getCommentId());
        if (target != null) {
            comment.setReplyToUserId(target.getUserId());
            comment.setReplyToCommentId(target.getCommentId());
        }
        comment.setContent(request.getContent());
        Comment saved = commentRepository.save(comment);
        boolean reply = target != null;
        userGrowthService.grantExp(currentUserId, reply ? "COMMENT_REPLY" : "COMMENT_CREATE", "COMMENT", saved.getCommentId(), reply ? 2 : 3);
        Long recipient = reply ? target.getUserId() : post.getUserId();
        if (!Objects.equals(recipient, currentUserId)) {
            String summary = reply ? "你的评论收到回复：" + saved.getContent() : "你的帖子收到新评论：" + post.getTitle();
            messageNotifyService.send(recipient, "COMMENT", notificationExcerpt(summary), "COMMENT", saved.getCommentId());
        }
        return saved;
    }

    private Comment findComment(Long id) {
        return commentRepository.findById(id).orElse(null);
    }

    private Comment threadRoot(Comment comment, Long postId, Function<Long, Comment> lookup) {
        Set<Long> visited = new HashSet<>();
        Comment current = comment;
        while (current != null && postId.equals(current.getPostId()) && visited.add(current.getCommentId())) {
            Long parentId = current.getParentId();
            if (parentId == null || parentId == 0) return current;
            current = lookup.apply(parentId);
        }
        return null;
    }

    private String notificationExcerpt(String value) {
        int max = 200;
        if (value.length() <= max) return value;
        int end = max - 1;
        if (Character.isHighSurrogate(value.charAt(end - 1))) end--;
        return value.substring(0, end) + "…";
    }

    public Comment commentById(Long commentId) {
        InputValidator.positiveId(commentId, "评论ID");
        return commentRepository.findById(commentId).orElseThrow(() -> new BizException("评论不存在"));
    }

    public void deleteComment(CurrentUser currentUser, Long commentId, boolean isAdmin) {
        Long currentUserId = requireCurrentUserId(currentUser);
        boolean adminMode = requireAdminModeIfRequested(currentUser, isAdmin);
        InputValidator.positiveId(commentId, "评论ID");
        Comment comment = commentRepository.findById(commentId).orElseThrow(() -> new BizException("评论不存在"));
        if (adminMode || comment.getUserId().equals(currentUserId)) {
            commentRepository.delete(comment);
            return;
        }
        Post post = getPost(comment.getPostId());
        if (post.getUserId().equals(currentUserId)) {
            commentRepository.delete(comment);
            return;
        }
        throw new BizException("无权删除该评论");
    }

    public Map<String, Object> toggleLike(CurrentUser currentUser, Long postId) {
        return toggleInteraction(currentUser, postId, "LIKE");
    }

    public Map<String, Object> toggleCollect(CurrentUser currentUser, Long postId) {
        return toggleInteraction(currentUser, postId, "COLLECT");
    }

    public Map<String, Object> toggleWatchLater(CurrentUser currentUser, Long postId) {
        return toggleInteraction(currentUser, postId, "WATCH_LATER");
    }

    public Map<String, Object> likeComment(CurrentUser currentUser, Long commentId) {
        return setCommentLike(currentUser, commentId, true);
    }

    public Map<String, Object> unlikeComment(CurrentUser currentUser, Long commentId) {
        return setCommentLike(currentUser, commentId, false);
    }

    private Map<String, Object> setCommentLike(CurrentUser currentUser, Long commentId, boolean desiredActive) {
        Long currentUserId = requireCurrentUserId(currentUser);
        InputValidator.positiveId(commentId, "评论ID");
        Comment comment = commentRepository.findById(commentId).orElseThrow(() -> new BizException("评论不存在"));
        Interaction exists = interactionRepository
                .findByUserIdAndTargetTypeAndTargetIdAndType(currentUserId, "COMMENT", commentId, "LIKE")
                .orElse(null);
        if (desiredActive && exists == null) {
            Interaction interaction = new Interaction();
            interaction.setUserId(currentUserId);
            interaction.setTargetType("COMMENT");
            interaction.setTargetId(commentId);
            interaction.setType("LIKE");
            interactionRepository.save(interaction);
        } else if (!desiredActive && exists != null) {
            interactionRepository.delete(exists);
        }
        long likeCount = interactionRepository.countByTargetTypeAndTargetIdAndType("COMMENT", commentId, "LIKE");
        comment.setLikeCount((int) likeCount);
        commentRepository.save(comment);
        Map<String, Object> result = new HashMap<>();
        result.put("active", desiredActive);
        result.put("likeCount", likeCount);
        return result;
    }

    public Map<String, Object> toggleCommentLike(CurrentUser currentUser, Long commentId) {
        Long currentUserId = requireCurrentUserId(currentUser);
        InputValidator.positiveId(commentId, "评论ID");
        Comment comment = commentRepository.findById(commentId).orElseThrow(() -> new BizException("评论不存在"));
        Interaction exists = interactionRepository
                .findByUserIdAndTargetTypeAndTargetIdAndType(currentUserId, "COMMENT", commentId, "LIKE")
                .orElse(null);
        boolean active;
        if (exists == null) {
            Interaction interaction = new Interaction();
            interaction.setUserId(currentUserId);
            interaction.setTargetType("COMMENT");
            interaction.setTargetId(commentId);
            interaction.setType("LIKE");
            interactionRepository.save(interaction);
            active = true;
        } else {
            interactionRepository.delete(exists);
            active = false;
        }
        long likeCount = interactionRepository.countByTargetTypeAndTargetIdAndType("COMMENT", commentId, "LIKE");
        comment.setLikeCount((int) likeCount);
        commentRepository.save(comment);
        Map<String, Object> result = new HashMap<>();
        result.put("active", active);
        result.put("likeCount", likeCount);
        return result;
    }

    public Post top(Long postId, String top) {
        InputValidator.positiveId(postId, "帖子ID");
        String value = InputValidator.requiredAllowed(top, Set.of("0", "1"), "置顶值");
        Post post = getPost(postId);
        post.setIsTop(value);
        return postRepository.save(post);
    }

    private Map<String, Object> toggleInteraction(CurrentUser currentUser, Long postId, String type) {
        Long currentUserId = requireCurrentUserId(currentUser);
        Post post = getPost(postId);
        Interaction exists = interactionRepository
                .findByUserIdAndTargetTypeAndTargetIdAndType(currentUserId, "POST", postId, type)
                .orElse(null);
        boolean active;
        if (exists == null) {
            Interaction interaction = new Interaction();
            interaction.setUserId(currentUserId);
            interaction.setTargetType("POST");
            interaction.setTargetId(postId);
            interaction.setType(type);
            interactionRepository.save(interaction);
            active = true;
            if (!post.getUserId().equals(currentUserId) && "LIKE".equals(type)) {
                messageNotifyService.send(post.getUserId(), "LIKE", "你的帖子收到一个赞：" + post.getTitle(), "POST", post.getPostId());
            }
            if ("LIKE".equals(type)) {
                userGrowthService.grantExp(currentUserId, "POST_LIKE", "POST", postId, 2);
            }
        } else {
            interactionRepository.delete(exists);
            active = false;
        }
        long likeCount = interactionRepository.countByTargetTypeAndTargetIdAndType("POST", postId, "LIKE");
        long collectCount = interactionRepository.countByTargetTypeAndTargetIdAndType("POST", postId, "COLLECT");
        post.setLikeCount((int) likeCount);
        post.setCollectCount((int) collectCount);
        postRepository.save(post);

        Map<String, Object> result = new HashMap<>();
        result.put("active", active);
        result.put("likeCount", likeCount);
        result.put("collectCount", collectCount);
        return result;
    }

    private Post getPost(Long postId) {
        InputValidator.positiveId(postId, "帖子ID");
        return postRepository.findById(postId).orElseThrow(() -> new BizException("帖子不存在"));
    }

    private Long requireCurrentUserId(CurrentUser currentUser) {
        if (currentUser == null || currentUser.id() == null) {
            throw new BizException("用户未登录，请先认证");
        }
        return currentUser.id();
    }

    private boolean requireAdminModeIfRequested(CurrentUser currentUser, boolean isAdmin) {
        boolean adminMode = isAdmin && currentUser != null && "ADMIN".equalsIgnoreCase(currentUser.role());
        if (isAdmin && !adminMode) {
            throw new BizException("无管理员操作权限");
        }
        return adminMode;
    }

    private Map<Long, Long> commentCountsByPostIds(List<Post> posts) {
        List<Long> postIds = posts.stream().map(Post::getPostId).filter(Objects::nonNull).distinct().toList();
        Map<Long, Long> counts = new HashMap<>();
        if (postIds.isEmpty()) {
            return counts;
        }
        List<Object[]> rows = commentRepository.countByPostIds(postIds);
        if (rows != null) {
            for (Object[] row : rows) {
                if (row != null && row.length >= 2 && row[0] instanceof Number pid && row[1] instanceof Number cnt) {
                    counts.put(pid.longValue(), cnt.longValue());
                }
            }
        }
        return counts;
    }

    private Map<Long, User> authorsByUserIds(List<Post> posts) {
        List<Long> userIds = posts.stream().map(Post::getUserId).filter(Objects::nonNull).distinct().toList();
        Map<Long, User> authors = new HashMap<>();
        if (userIds.isEmpty()) {
            return authors;
        }
        for (User user : userRepository.findAllById(userIds)) {
            if (user != null && user.getUserId() != null) {
                userGrowthService.fillGrowthInfo(user);
                authors.put(user.getUserId(), user);
            }
        }
        return authors;
    }

    private Map<String, Object> toPostVO(Post post,
                                         Map<Long, String> equipmentNames,
                                         Map<Long, Long> commentCounts,
                                         Map<Long, User> authors) {
        Map<String, Object> map = new HashMap<>();
        map.put("postId", post.getPostId());
        map.put("userId", post.getUserId());
        map.put("title", post.getTitle());
        map.put("content", post.getContent());
        map.put("images", post.getImages());
        map.put("category", post.getCategory());
        map.put("equipmentId", post.getEquipmentId());
        map.put("equipmentName", equipmentNames.get(post.getEquipmentId()));
        map.put("categoryGroup",com.skatehub.util.PostCategoryOptions.group(post.getCategory()));
        map.put("likeCount", post.getLikeCount());
        map.put("collectCount", post.getCollectCount());
        map.put("isTop", post.getIsTop());
        map.put("createTime", post.getCreateTime());
        map.put("commentCount", commentCounts.getOrDefault(post.getPostId(), 0L));
        User user = post.getUserId() == null ? null : authors.get(post.getUserId());
        map.put("authorName", user == null ? "已注销用户" : user.getUsername());
        map.put("authorAvatar", user == null ? null : user.getAvatar());
        map.put("authorLevel", user == null || user.getLevel() == null ? 1 : user.getLevel());
        return map;
    }

    private Map<String, Object> toCommentVO(Comment comment) {
        return toCommentVO(comment, List.of());
    }

    private Map<String, Object> toCommentVO(Comment comment, List<Comment> replies) {
        Map<String, Object> map = new HashMap<>();
        map.put("commentId", comment.getCommentId());
        map.put("postId", comment.getPostId());
        map.put("userId", comment.getUserId());
        map.put("parentId", comment.getParentId());
        map.put("replyToUserId", comment.getReplyToUserId());
        map.put("replyToCommentId", comment.getReplyToCommentId());
        map.put("content", comment.getContent());
        map.put("likeCount", comment.getLikeCount() == null ? 0 : comment.getLikeCount());
        map.put("createTime", comment.getCreateTime());
        User user = userRepository.findById(comment.getUserId()).orElse(null);
        map.put("username", user == null ? "已注销用户" : user.getUsername());
        map.put("avatar", user == null ? null : user.getAvatar());
        if (comment.getReplyToUserId() != null) {
            User replyToUser = userRepository.findById(comment.getReplyToUserId()).orElse(null);
            map.put("replyToUsername", replyToUser == null ? "已注销用户" : replyToUser.getUsername());
        } else {
            map.put("replyToUsername", null);
        }
        map.put("replies", replies.stream().map(this::toCommentVO).toList());
        return map;
    }
}
