package com.skatehub.dao;

import com.skatehub.pojo.Post;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import java.time.LocalDateTime;
import java.util.List;

public interface PostRepository extends JpaRepository<Post, Long> {

    // Same universe as searchPublicPosts: posts currently have no public-status/deletion predicate.
    @Query("select distinct p.category from Post p where p.category is not null and trim(p.category) <> ''")
    List<String> findPublicCategories();

    Page<Post> findAllByOrderByIsTopDescCreateTimeDesc(Pageable pageable);

    Page<Post> findByCategoryOrderByIsTopDescCreateTimeDesc(String category, Pageable pageable);

    @Query(value = """
            SELECT p.*
            FROM tb_post p
            WHERE (:allCategories = true OR p.category IN (:categories) OR (:uncategorized = true AND (p.category IS NULL OR trim(p.category) = '')))
              AND (:equipmentId IS NULL OR p.equipment_id = :equipmentId)
              AND (:keyword IS NULL OR :keyword = ''
                   OR LOWER(p.title) LIKE :keyword ESCAPE '!'
                   OR LOWER(p.content) LIKE :keyword ESCAPE '!')
            ORDER BY
              CASE WHEN :sort <> 'latest' THEN p.is_top ELSE '0' END DESC,
              CASE WHEN :sort = 'likes' THEN IFNULL(p.like_count, 0) ELSE 0 END DESC,
              CASE WHEN :sort = 'comments' THEN (SELECT COUNT(1) FROM tb_comment c WHERE c.post_id = p.post_id) ELSE 0 END DESC,
              CASE WHEN :sort = 'hot' THEN (IFNULL(p.like_count, 0) * 2 + (SELECT COUNT(1) FROM tb_comment c2 WHERE c2.post_id = p.post_id)) ELSE 0 END DESC,
              p.create_time DESC,
              p.post_id DESC
            """,
            countQuery = """
                    SELECT COUNT(1)
                    FROM tb_post p
                    WHERE (:allCategories = true OR p.category IN (:categories) OR (:uncategorized = true AND (p.category IS NULL OR trim(p.category) = '')))
                      AND (:equipmentId IS NULL OR p.equipment_id = :equipmentId)
                      AND (:keyword IS NULL OR :keyword = ''
                           OR LOWER(p.title) LIKE :keyword ESCAPE '!'
                           OR LOWER(p.content) LIKE :keyword ESCAPE '!')
                    """,
            nativeQuery = true)
    Page<Post> searchPublicPostsByCategories(@Param("keyword") String keyword,
                                 @Param("categories") List<String> categories,
                                 @Param("allCategories") boolean allCategories,
                                 @Param("uncategorized") boolean uncategorized,
                                 @Param("equipmentId") Long equipmentId,
                                 @Param("sort") String sort,
                                 Pageable pageable);

    default Page<Post> searchPublicPosts(String keyword,String category,String sort,Pageable pageable) {
        return searchPublicPosts(keyword, category, sort, null, pageable);
    }

    default Page<Post> searchPublicPosts(String keyword, String category, String sort, Long equipmentId, Pageable pageable) {
        boolean all=category==null||category.isBlank();
        List<String> expanded=com.skatehub.util.PostCategoryOptions.expand(category,all?List.of():findPublicCategories());
        return searchPublicPostsByCategories(keyword,expanded.isEmpty()?List.of(""):expanded,all,
            com.skatehub.util.PostCategoryOptions.FALLBACK.equals(category), equipmentId, sort,pageable);
    }

    @Query(value = """
            SELECT p.*
            FROM tb_post p
            LEFT JOIN tb_user u ON u.user_id = p.user_id
            WHERE (:category IS NULL OR :category = '' OR p.category = :category)
              AND (:top IS NULL OR :top = '' OR :top = 'all'
                   OR (:top = 'top' AND p.is_top = '1')
                   OR (:top = 'normal' AND (p.is_top IS NULL OR p.is_top <> '1')))
              AND (:keyword IS NULL OR :keyword = ''
                   OR LOWER(p.title) LIKE :keyword ESCAPE '!'
                   OR LOWER(p.content) LIKE :keyword ESCAPE '!'
                   OR LOWER(u.username) LIKE :keyword ESCAPE '!')
            ORDER BY
              CASE WHEN :sort = 'likes' THEN IFNULL(p.like_count, 0) ELSE 0 END DESC,
              CASE WHEN :sort = 'comments' THEN (SELECT COUNT(1) FROM tb_comment c WHERE c.post_id = p.post_id) ELSE 0 END DESC,
              CASE WHEN :sort = 'collects' THEN IFNULL(p.collect_count, 0) ELSE 0 END DESC,
              p.is_top DESC,
              p.create_time DESC,
              p.post_id DESC
            """,
            countQuery = """
                    SELECT COUNT(1)
                    FROM tb_post p
                    LEFT JOIN tb_user u ON u.user_id = p.user_id
                    WHERE (:category IS NULL OR :category = '' OR p.category = :category)
                      AND (:top IS NULL OR :top = '' OR :top = 'all'
                           OR (:top = 'top' AND p.is_top = '1')
                           OR (:top = 'normal' AND (p.is_top IS NULL OR p.is_top <> '1')))
                      AND (:keyword IS NULL OR :keyword = ''
                           OR LOWER(p.title) LIKE :keyword ESCAPE '!'
                           OR LOWER(p.content) LIKE :keyword ESCAPE '!'
                           OR LOWER(u.username) LIKE :keyword ESCAPE '!')
                    """,
            nativeQuery = true)
    Page<Post> searchAdminPosts(@Param("keyword") String keyword,
                                @Param("category") String category,
                                @Param("top") String top,
                                @Param("sort") String sort,
                                Pageable pageable);

    List<Post> findByUserIdOrderByCreateTimeDesc(Long userId);

    Page<Post> findByUserIdOrderByCreateTimeDesc(Long userId, Pageable pageable);

    long countByUserId(Long userId);

    long countByCreateTimeBetween(LocalDateTime start, LocalDateTime end);

    List<Post> findTop10ByOrderByLikeCountDescCreateTimeDesc();

    List<Post> findTop100ByOrderByIsTopDescLikeCountDescCollectCountDescCreateTimeDesc();
}
