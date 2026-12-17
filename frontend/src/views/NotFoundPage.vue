<template>
  <section class="not-found" aria-labelledby="not-found-title">
    <h1 id="not-found-title">这个页面找不到了</h1>
    <p>链接可能已变更。你可以返回首页，或去社区找帖子。</p>
    <div class="not-found-actions">
      <RouterLink to="/" class="btn-primary">返回首页</RouterLink>
      <RouterLink to="/community" class="btn-soft">去社区</RouterLink>
    </div>
  </section>
</template>

<style scoped>
.not-found {
  max-width: 640px;
  margin: clamp(12px, 5vh, 56px) auto;
  padding: clamp(20px, 5vw, 44px);
  border: 1px solid var(--lg-border, var(--line));
  border-radius: 20px;
  background: var(--lg-surface, var(--surface));
  color: var(--lg-text, var(--text));
}
.not-found h1 { margin: 0; font-size: clamp(24px, 4vw, 38px); line-height: 1.3; }
.not-found p { margin: 10px 0 20px; line-height: 1.65; color: var(--lg-muted, var(--text-muted)); }
.not-found-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.not-found-actions a { align-items: center; display: inline-flex; min-height: 44px; }
</style>
