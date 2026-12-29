<template>
  <section ref="pageRoot" class="messages-page" @pointerdown="markActive" @keydown="markActive">
    <div class="messages-layout" :class="{ 'has-thread': selectedConversationId }" :style="layoutGridStyle">
      <aside ref="conversationList" class="conversation-list" aria-label="私信会话列表">
        <header class="messages-header">
          <h1>私信</h1>
          <div class="header-action-group">
            <button
              class="icon-button"
              type="button"
              aria-label="发起新私信"
              title="发起新私信"
              @click="newChatOpen = true"
            >
              <AppIcon name="plus" :size="17" />
            </button>
            <button
              class="icon-button"
              type="button"
              aria-label="全部标为已读"
              title="全部标为已读"
              @click="markAllConversationsRead"
            >
              <span aria-hidden="true" style="font-size:13px;font-weight:700">✓✓</span>
            </button>
            <button
              class="icon-button"
              type="button"
              aria-label="私信设置与收藏"
              title="私信设置与收藏"
              @click="settingsOpen = true"
            >
              <span aria-hidden="true" style="font-size:15px">⚙</span>
            </button>
            <button
              class="icon-button"
              type="button"
              :disabled="loadingConversations"
              aria-label="刷新会话"
              title="刷新会话"
              @click="loadConversations({ keepSelection: true, resetPage: true })"
            >
              <AppIcon name="refresh" :size="17" />
            </button>
          </div>
        </header>

        <div class="conversation-tabs" role="tablist" aria-label="会话分类">
          <button
            v-for="t in conversationTabs"
            :key="t.key"
            type="button"
            role="tab"
            :aria-selected="activeTab === t.key"
            :class="{ active: activeTab === t.key }"
            @click="switchConversationTab(t.key)"
          >
            {{ t.label }}
          </button>
        </div>

        <div class="conversation-tools">
          <label class="search-box">
            <AppIcon name="search" :size="17" />
            <input
              v-model="conversationKeyword"
              type="search"
              aria-label="搜索私信会话"
              placeholder="搜索昵称 / 备注 / 聊天"
              @input="loadConversations({ keepSelection: true, resetPage: true })"
            />
          </label>
          <label class="unread-filter">
            <input
              v-model="unreadOnly"
              type="checkbox"
              @change="loadConversations({ keepSelection: true, resetPage: true })"
            />
            未读
          </label>
        </div>

        <div class="list-heading">
          <h2>{{ hasConversationFilters ? '筛选结果' : '全部会话' }}</h2>
          <span v-if="!loadingConversations && !conversationError">{{ conversationTotal }} 个</span>
        </div>

        <div v-if="conversationError" class="inline-error inbox-error">
          <p role="alert">{{ conversationError }}</p>
          <button v-if="!conversations.length" class="btn-soft" type="button"
            @click="loadConversations({ keepSelection: true, resetPage: true })">重新加载会话</button>
        </div>
        <p v-if="loadingConversations && !conversations.length" class="muted list-status" role="status">会话加载中…</p>
        <div v-else-if="!conversations.length && !conversationError" class="empty-tip inbox-empty" role="status">
          <template v-if="hasConversationFilters">
            <strong>{{ conversationKeyword.trim() ? '找不到匹配会话' : '没有未读会话' }}</strong>
            <button type="button" class="btn-soft" @click="clearConversationFilters">清除筛选</button>
          </template>
          <template v-else>
            <strong>还没有私信</strong>
            <p>从板友的公开主页可以发起私信。</p>
            <a href="/community" @click.left.exact.prevent="router.push('/community')">去社区找滑友</a>
          </template>
        </div>

        <div v-for="conversation in conversations" :key="conversation.conversationId" class="conversation-entry" :class="{ pinned: conversation.pinned }">
          <button class="avatar-wrap" type="button" :disabled="!!recording"
            :aria-label="'查看' + (conversation.remarkName || conversation.otherUsername || '对方') + '资料'" @click="showContact($event, conversation)">
            <img class="conversation-avatar" :src="avatarFor(conversation)" alt="" @error="fallbackAvatar" />
            <i v-if="conversation.unreadCount || conversation.manualUnread" :class="{ muted: conversation.muted }" aria-hidden="true"></i>
          </button>
          <button type="button" class="conversation-item"
            :class="{ active: Number(selectedConversationId) === Number(conversation.conversationId) }"
            :aria-pressed="Number(selectedConversationId) === Number(conversation.conversationId)"
            @click="selectConversation(conversation.conversationId)">
            <span class="conversation-copy">
              <span class="conversation-topline">
                <strong>
                  <span v-if="conversation.pinned" class="pin-flag" title="已置顶">📌</span>
                  {{ conversation.remarkName || conversation.otherUsername || '滑手' }}
                  <span v-if="conversation.groupTag" class="group-pill">{{ conversation.groupTag }}</span>
                </strong>
                <small>{{ formatConversationTime(conversation.lastMessageTime) }}</small>
              </span>
              <span v-if="drafts.has(Number(conversation.conversationId))" class="conversation-preview conversation-draft">[草稿] {{ drafts.get(Number(conversation.conversationId)) }}</span>
              <span v-else class="conversation-preview">
                <span v-if="conversation.muted" class="mute-flag" title="消息免打扰">🔕</span>
                {{ conversation.lastMessageContent || '还没有消息' }}
              </span>
            </span>
            <span v-if="conversation.unreadCount && !conversation.muted" class="unread-dot" :aria-label="`${conversation.unreadCount} 条未读消息`">{{ conversation.unreadCount }}</span>
            <span v-else-if="conversation.unreadCount || conversation.manualUnread" class="unread-mini-dot" aria-label="有未读消息"></span>
          </button>
          <button type="button" class="conv-more-btn" aria-label="会话操作" title="置顶 / 免打扰 / 隐藏"
            @click.stop="toggleConvMenu(conversation.conversationId)">⋯</button>
          <div v-if="openConvMenuId === conversation.conversationId" class="conv-popover" @click.stop>
            <button type="button" @click="updateConvPref(conversation, { pinned: !conversation.pinned })">{{ conversation.pinned ? '取消置顶' : '置顶会话' }}</button>
            <button type="button" @click="updateConvPref(conversation, { muted: !conversation.muted })">{{ conversation.muted ? '恢复提醒' : '消息免打扰' }}</button>
            <button type="button" @click="updateConvPref(conversation, { manualUnread: !conversation.manualUnread })">{{ conversation.manualUnread ? '标为已读' : '标为未读' }}</button>
            <button type="button" @click="hideConversation(conversation)">隐藏会话</button>
          </div>
        </div>

        <button
          v-if="hasMoreConversations"
          class="load-more"
          type="button"
          :disabled="loadingConversations"
          @click="loadMoreConversations"
        >
          加载更多会话
        </button>
        <div class="sidebar-resizer" title="拖拽调整宽度" @pointerdown="startResizeSidebar"></div>
      </aside>

      <PrivateChatHistory :visible="historyOpen" :conversation-id="selectedConversationId"
        :counterparty="activeConversation?.remarkName || activeConversation?.otherUsername || '对方'" @close="historyOpen = false" />
      <SocialModal :visible="sparkOpen" title="滑板聊天火花" @close="sparkOpen = false">
        <div v-if="spark" class="spark-info spark-card-upgraded">
          <div class="spark-hero" :style="{ '--spark-color': sparkDetail?.tierColor || '#f97316' }">
            <span class="spark-hero-icon" :class="{ lit: spark.days > 0, pulse: spark.todayState !== 'BOTH' }">{{ sparkDetail?.tierIcon || (spark.days > 0 ? '🔥' : '✦') }}</span>
            <div>
              <span class="spark-tier-badge">{{ sparkDetail?.tierName || (spark.days > 0 ? '连续火花' : '待点燃') }}</span>
              <strong>{{ spark.days ? (spark.capped ? '366 天以上' : '已连续 ' + spark.days + ' 天') : '还没有连续记录' }}</strong>
            </div>
          </div>
          <p role="status" class="spark-status-text">{{ sparkHint }}</p>
          <p v-if="sparkDetail && spark.todayState !== 'BOTH'" class="spark-countdown">
            ⏰ 距离今日火花熄灭约剩 <b>{{ sparkDetail.hoursRemainingToday }}</b> 小时（北京时间 24:00）
          </p>
          <div v-if="sparkDetail" class="spark-milestone">
            <div class="milestone-head">
              <span>下一里程碑：{{ sparkDetail.nextMilestoneDays }} 天</span>
              <small>{{ sparkDetail.daysToNextMilestone > 0 ? `还差 ${sparkDetail.daysToNextMilestone} 天` : '已达最高档！' }}</small>
            </div>
            <div class="milestone-bar"><i :style="{ width: sparkDetail.progressPercent + '%' }"></i></div>
          </div>
          <div v-if="sparkDetail?.last7Days?.length" class="spark-week-strip">
            <div v-for="day in sparkDetail.last7Days" :key="day.date" class="spark-day-cell" :class="{ lit: day.lit, partial: !day.lit && (day.mine || day.theirs), today: day.today }">
              <span class="day-dot">{{ day.lit ? '🔥' : day.mine || day.theirs ? '✨' : '·' }}</span>
              <small>{{ day.today ? '今天' : day.weekday }}</small>
            </div>
          </div>
          <div v-if="sparkDetail" class="spark-stats-row">
            <span>历史最长：<b>{{ sparkDetail.longestStreak }} 天</b></span>
            <span>累计双聊：<b>{{ sparkDetail.totalActiveDays }} 天</b></span>
          </div>
          <div v-if="spark.todayState !== 'BOTH' && sparkDetail?.quickIgnitePrompts?.length" class="spark-ignite-box">
            <small>一键续火花：</small>
            <div class="spark-ignite-btns">
              <button v-for="prompt in sparkDetail.quickIgnitePrompts" :key="prompt" type="button" @click="igniteSparkWith(prompt)">{{ prompt }}</button>
            </div>
          </div>
          <p class="spark-footnote">按北京时间算，同一天双方都发过一条消息才续上。火花只在你们的会话里显示。</p>
        </div>
      </SocialModal>
      <section ref="threadPanel" class="message-thread" :class="['theme-' + chatTheme, { 'drag-active': dragActive }]" aria-label="私信对话"
        @dragenter="onDragEnter" @dragover="allowFileDrop" @dragleave="onDragLeave" @drop="dropFiles">
        <div v-if="dragActive" class="drag-overlay" aria-hidden="true">松开鼠标即可添加图片或文件到当前会话</div>
        <div v-if="!selectedConversationId" class="thread-empty">
          <span class="thread-empty-icon"><AppIcon name="message" :size="26" /></span>
          <template v-if="conversations.length">
            <strong>选择一个会话</strong>
            <p>从左侧选择想继续的对话。</p>
          </template>
          <template v-else-if="loadingConversations">
            <strong>正在打开私信</strong>
          </template>
          <template v-else-if="conversationError">
            <strong>暂时没加载成功</strong>
            <p>可刷新左侧的会话列表。</p>
          </template>
          <template v-else-if="hasConversationFilters">
            <strong>没有可打开的会话</strong>
            <p>清除筛选或换个关键词试试。</p>
          </template>
          <template v-else>
            <strong>你的对话会显示在这里</strong>
            <p>从社区认识滑友，打开对方主页就能发起私信。</p>
          </template>
        </div>

        <template v-else>
          <div class="thread-header">
            <button class="thread-back icon-button" type="button" aria-label="返回会话列表" @click="router.push('/messages')">
              <AppIcon name="arrow-left" :size="16" />
            </button>
            <button class="avatar-wrap" type="button" aria-label="查看对方资料"
              :disabled="!!recording" @click="showContact($event, activeConversation)">
              <img class="thread-avatar" :src="avatarFor(activeConversation)" alt="" @error="fallbackAvatar" />
            </button>
            <div class="thread-identity">
              <h2>{{ activeConversation?.remarkName || activeConversation?.otherUsername || '私信会话' }}</h2>
              <p v-if="typingActive" class="typing-indicator" role="status">对方正在输入…</p>
              <p v-else>{{ activeConversation?.lastMessageTime ? `最近消息 ${formatConversationTime(activeConversation.lastMessageTime)}` : '开始新的对话' }}</p>
            </div>
            <button v-if="spark" type="button" class="thread-spark icon-button" :class="{ 'spark-celebrate': sparkBurst }"
              :style="{ '--spark-color': sparkDetail?.tierColor || '#f97316' }"
              :aria-label="'聊天火花' + (sparkDetail?.tierName ? ' · ' + sparkDetail.tierName : '')"
              :title="sparkDetail ? `${sparkDetail.tierName} · 已续 ${spark.days} 天` : '聊天火花'"
              @click="openSparkModal">
              <span aria-hidden="true" :class="{ lit: spark.days > 0 }">{{ sparkDetail?.tierIcon || '✦' }}</span>
              <span v-if="spark.days > 0" aria-hidden="true">{{ spark.capped ? '366+' : spark.days }}</span>
            </button>
            <button class="thread-history icon-button" type="button"
              aria-label="查找聊天记录" title="查找聊天记录与媒体" @click="searchDrawerOpen = true">
              <AppIcon name="search" :size="17" />
            </button>
            <button class="icon-button" type="button"
              aria-label="会话资料与设置" title="会话资料、备注与共同活动" @click="openProfileDrawer">
              <AppIcon name="user" :size="17" />
            </button>
            <button
              class="thread-refresh icon-button"
              type="button"
              :disabled="loadingMessages"
              aria-label="刷新当前对话"
              title="刷新当前对话"
              @click="loadMessages(selectedConversationId)"
            >
              <AppIcon name="refresh" :size="17" />
            </button>
          </div>

          <div v-if="failedMessagesCount > 0" class="failed-banner" role="alert">
            <span>有 {{ failedMessagesCount }} 条消息发送失败</span>
            <button type="button" :disabled="sendingMessage" @click="retryAllFailed">一键全部重发</button>
          </div>

          <div ref="messageScroller" class="message-scroll" @scroll="handleMessageScroll" @wheel.passive="closeContextMenu">
            <button
              v-if="hasMoreMessages"
              class="load-older"
              type="button"
              :disabled="loadingMoreMessages"
              @click="loadOlderMessages"
            >
              {{ loadingMoreMessages ? '加载中...' : '加载更早消息' }}
            </button>
            <p v-if="olderError" class="inline-error">{{ olderError }}</p>
            <p v-if="loadingMessages" class="muted">消息加载中...</p>
            <p v-else-if="messageError" class="inline-error">{{ messageError }}</p>
            <div v-else-if="!messages.length" class="empty-tip icebreaker-box">
              <p>这段会话还没有消息，先打个招呼吧：</p>
              <div class="icebreaker-pills">
                <button v-for="tip in icebreakers" :key="tip" type="button" @click="sendIcebreaker(tip)">{{ tip }}</button>
              </div>
            </div>
            <template v-if="!loadingMessages && !messageError">
              <template v-for="(message, index) in messages" :key="message.clientId || message.messageId">
                <div v-if="times[index].date && times[index].date !== times[index - 1]?.date" class="date-divider">
                  <span>{{ formatWechatDateLabel(times[index].date) }}</span>
                </div>
                <div v-if="firstUnreadMessageId && message.messageId === firstUnreadMessageId" class="unread-divider" role="status">
                  <span>以下为新消息</span>
                </div>
                <div v-if="message.messageType === 'nudge'" :data-message-id="message.messageId" class="nudge-pill">
                  <span>🛹 {{ message.content }}</span>
                </div>
                <div
                  v-else
                  :data-message-id="message.messageId"
                  class="message-row"
                  :class="{
                    mine: isMine(message),
                    failed: message.deliveryStatus === 'failed',
                    grouped: isGroupedRow(index),
                    highlighted: !!message.messageId && highlightedMessageId === message.messageId,
                    selected: multiSelectMode && selectedMessageIds.has(message.messageId)
                  }"
                  @click="multiSelectMode && message.messageId && toggleSelectMessage(message.messageId)"
                >
                  <input
                    v-if="multiSelectMode && message.messageId"
                    type="checkbox"
                    class="multi-check"
                    :checked="selectedMessageIds.has(message.messageId)"
                    aria-label="选择消息"
                    @click.stop="toggleSelectMessage(message.messageId)"
                  />
                  <button class="avatar-wrap" :class="{ 'avatar-hidden': isGroupedRow(index), 'nudge-shake': nudgedAvatar }" type="button"
                    :aria-label="isMine(message) ? '查看我的资料' : '查看对方资料（双击拍一拍）'"
                    :title="isMine(message) ? '查看资料' : '单击查看资料，双击拍一拍'"
                    :disabled="!!recording"
                    @click.stop="onAvatarClick($event, activeConversation, isMine(message))"
                    @dblclick.stop="!isMine(message) && onAvatarDblClick()">
                    <img class="message-avatar" :src="isMine(message) ? myAvatar : avatarFor(activeConversation)" alt="" @error="fallbackAvatar" />
                  </button>
                  <div class="message-stack">
                    <div
                      class="message-bubble"
                      :class="{ 'bubble-clear': message.messageType === 'sticker' || message.messageType === 'card' || message.messageType === 'forward' }"
                      :tabindex="message.messageId ? 0 : undefined"
                      :aria-haspopup="message.messageId ? 'menu' : undefined"
                      @contextmenu.prevent="openContextMenu($event, message)"
                      @keydown.shift.f10.prevent="openContextMenu($event, message)"
                      @pointerdown="startLongPress($event, message)"
                      @pointermove="checkLongPress"
                      @pointerup="cancelLongPress"
                      @pointercancel="cancelLongPress"
                      @click.capture="suppressLongPressClick"
                      @dblclick="(!message.messageType || message.messageType === 'text') && openReader(message.content)"
                    >
                      <button v-if="message.messageType === 'voice'" type="button" class="voice-play"
                        :style="{ width: 76 + Math.min(60, message.attachment.durationMs / 1000) * 2 + 'px' }"
                        :class="{ sounding: audible === (message.messageId || message.clientId) }"
                        :disabled="!!recording" @click="playVoice(message)">
                        <svg width="21" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                          <path d="M3 10h3l5-4v12l-5-4H3Z" fill="currentColor" />
                          <path d="M15 9q3 3 0 6" /><path d="M18 5q7 7 0 14" />
                        </svg>
                        <span class="voice-label">{{ playing === (message.messageId || message.clientId) ? '暂停' : '播放语音' }}</span>
                        {{ Math.ceil(message.attachment.durationMs / 1000) }}″
                      </button>
                      <MessageCard
                        v-else-if="message.messageType === 'sticker' || message.messageType === 'card' || message.messageType === 'forward'"
                        :message="message"
                        :mine="isMine(message)"
                        @card-action="handleCardAction"
                      />
                      <MessageVideo v-else-if="message.messageType === 'video'" :message="message" :signal="media.signal" @resize="isNearBottom() && scrollToBottom()"
                        :disabled="!!recording" @open="stopAudio" />
                      <MessageAttachment v-else-if="message.attachment" :message="message" :thumbnails="thumbnails" :gallery="galleryImages" @annotate="openAnnotateFromMessage" />
                      <p v-else>
                        <template v-for="(tok, tIdx) in tokenizeMessageText(message.content)" :key="tIdx">
                          <img v-if="tok.type === 'emoji'" :src="tok.url" :alt="tok.code" :title="tok.label" class="inline-emoji" />
                          <a v-else-if="tok.type === 'link'" :href="tok.href" target="_blank" rel="noopener noreferrer" class="msg-link" @click.stop>{{ tok.label }}</a>
                          <template v-else>{{ tok.value }}</template>
                        </template>
                      </p>
                      <i v-if="unheard(message)" class="unheard" aria-label="未听"></i>
                    </div>
                    <blockquote
                      v-if="message.replyTo"
                      class="quote external-quote"
                      :class="{ clickable: message.replyTo.available !== false && message.replyTo.messageId }"
                      @click="message.replyTo.available !== false && message.replyTo.messageId && jumpToMessage(message.replyTo.messageId)"
                    >
                      {{ quoteText(message.replyTo) }}
                    </blockquote>
                    <div v-if="message.reactions?.length" class="reaction-bar">
                      <button
                        v-for="rx in message.reactions"
                        :key="rx.emoji"
                        type="button"
                        class="reaction-pill"
                        :class="{ mine: rx.mine }"
                        @click.stop="toggleReaction(message, rx.emoji)"
                      >
                        {{ rx.emoji }} {{ rx.count }}
                      </button>
                    </div>
                    <span class="message-meta">
                      {{ times[index].time }}
                      <template v-if="message.deliveryStatus === 'sending' && message.transfer">
                        <em>{{ message.transfer.text }}</em>
                        <button v-if="message.transfer.cancel" class="message-action" type="button" @click="message.transfer.cancel">取消</button>
                      </template>
                      <em v-else-if="message.deliveryStatus === 'sending'">{{ message.photo ? '发送中 ' + message.photo.percent + '%' : message.uploadPercent != null ? '上传中 ' + message.uploadPercent + '%' : '发送中...' }}</em>
                      <button v-if="message.deliveryStatus === 'sending' && message.abortUpload" type="button" class="message-action" @click.stop="message.abortUpload()">取消</button>
                      <em v-else-if="message.deliveryStatus === 'cancelled'">已取消上传</em>
                      <button v-if="message.deliveryStatus === 'cancelled'" type="button" class="message-action" @click.stop="dismissCancelledMessage(message.clientId)">移除</button>
                      <em v-else-if="message.deliveryStatus === 'failed'">发送失败</em>
                      <em v-else-if="isMine(message) && message.deliveryStatus !== 'sending'">{{ message.readStatus === '1' ? '已读' : '已发送' }}</em>
                    </span>
                    <div v-if="message.messageId && reactionPickerMsgId === message.messageId" class="reaction-picker" @click.stop>
                      <button v-for="em in REACTION_EMOJIS" :key="em" type="button" @click="toggleReaction(message, em)">{{ em }}</button>
                    </div>
                    <button v-if="message.deliveryStatus === 'failed' && message.replyTo" class="message-action"
                      type="button" :disabled="sendingMessage" @click="message.replyTo = null">取消引用</button>
                    <button
                      v-if="message.deliveryStatus === 'failed'"
                      class="retry-link"
                      type="button"
                      :disabled="sendingMessage"
                      @click="retryMessage(message)"
                    >
                      重试
                    </button>
                  </div>
                </div>
              </template>
            </template>
            <button v-if="viewingHistoricalContext" class="new-message-tip back-latest-tip" type="button" @click="returnToLatestMessages">
              回到最新消息 ↓
            </button>
            <button v-else-if="hasNewMessages" class="new-message-tip" type="button" @click="scrollToBottom()">
              有新消息
            </button>
          </div>
          <Teleport to="body">
            <div
              v-if="contextMenu.message"
              ref="bubbleMenu"
              class="bubble-context-menu"
              role="menu"
              aria-label="消息操作"
              :class="{ compact: menuActions.length <= 6, above: contextMenu.above }"
              :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px', '--tip-x': contextMenu.tip + 'px' }"
              @pointerdown.stop
              @click.stop="closeContextMenu"
            >
              <button v-for="item in menuActions" :key="item.label" type="button" role="menuitem"
                :aria-label="item.label" :disabled="item.disabled" @click="item.run()">
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
                  <path :d="item.icon" />
                </svg>
                {{ item.text }}
              </button>
            </div>
          </Teleport>

          <div v-if="multiSelectMode" class="multi-select-bar">
            <span>已选 {{ selectedMessageIds.size }} 条</span>
            <button type="button" :disabled="!selectedMessageIds.size" @click="openForwardModal('single')">逐条转发</button>
            <button type="button" :disabled="!selectedMessageIds.size" @click="openForwardModal('merge')">合并转发</button>
            <button type="button" :disabled="!selectedMessageIds.size" @click="starSelectedMessages">批量收藏</button>
            <button type="button" :disabled="!selectedMessageIds.size" @click="exportLongImage">导出脱敏长图</button>
            <button type="button" class="cancel-multi" @click="exitMultiSelect">取消</button>
          </div>

          <div v-if="suggestedStickers.length && !stickersOpen" class="sticker-suggest-bar">
            <span class="suggest-tag">推荐表情</span>
            <button
              v-for="st in suggestedStickers"
              :key="st.pack + ':' + st.key"
              type="button"
              :title="st.label"
              @click="sendSuggestedSticker(st)"
            >
              <img :src="st.url" :alt="st.label" />
            </button>
          </div>

          <div v-if="detectedSiteCard" class="site-card-tip">
            <span>识别到{{ detectedSiteCard.label }}，可直接转为互动卡片发送</span>
            <button type="button" @click="sendDetectedSiteCard">转为卡片发送</button>
          </div>

          <div v-if="quickReplyPopupOpen && quickReplies.length" class="quick-reply-popup">
            <button v-for="qr in quickReplies" :key="qr.replyId" type="button" @click="insertQuickReply(qr)">
              <strong>/{{ qr.shortcut }}</strong>
              <span>{{ qr.content }}</span>
            </button>
          </div>

          <p v-if="sendError" role="alert" class="composer-error">{{ sendError }}</p>
          <form class="composer" @submit.prevent="sendMessage">
            <div v-if="holding" class="hold-meter" :class="{ cancelling }" role="status">
              <strong>{{ cancelling ? '松开取消' : recording === '录音中' ? '松开发送 · 上滑取消' : recording }}</strong>
              <template v-if="recording === '录音中'">
                <div><i v-for="(level, index) in levels" :key="index" :style="{ height: level + 'px' }" /></div>
                {{ 60 - seconds }} 秒
              </template>
            </div>
            <div v-else-if="recording" class="voice-controls">
              <span role="status">{{ recording }}{{ recording === '录音中' ? ' ' + seconds + 's / 60s' : '' }}</span>
              <button type="button" @click="cancelVoice">取消</button>
              <button v-if="recording === '录音中'" type="button" class="btn-primary" @click="stopRecording">停止</button>
            </div>
            <button v-show="!recording || holding" class="icon-button" type="button" :aria-label="voiceMode ? '切换键盘' : '录制语音'"
              :disabled="!!recording || !!pendingFile || sendingMessage || loadingMessages" @click="switchVoice">
              <svg v-if="voiceMode" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
                <rect x="2" y="5" width="20" height="14" rx="2" />
                <path d="M5 9h2m2 0h2m2 0h2m2 0h2M5 12h2m2 0h2m2 0h2m2 0h2M8 15h8" />
              </svg>
              <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                <rect x="9" y="2" width="6" height="13" rx="3" />
                <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6" />
              </svg>
            </button>
            <StickerPicker
              v-if="stickersOpen"
              :user-id="currentUserId"
              @select="selectSticker"
              @send-sticker="sendRichSticker"
              @insert-inline="insertInlineEmoji"
              @close="stickersOpen = false"
            />
            <button v-show="!recording || holding" class="icon-button sticker-toggle" type="button" aria-label="表情包" :aria-expanded="stickersOpen"
              :disabled="!!recording || sendingMessage || loadingMessages" @click="toggleStickers">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path stroke-linecap="round" d="M9 10v.4m6-.4v.4M8 14a5 5 0 0 0 8 0" />
              </svg>
            </button>
            <button v-show="!recording || holding" class="icon-button card-toggle" type="button" aria-label="发送滑板卡片" title="约滑邀请 / 选板单 / 场地 / 活动"
              :disabled="!!recording || sendingMessage || loadingMessages" @click="cardModalOpen = true">
              <span aria-hidden="true" style="font-size:17px">🛹</span>
            </button>
            <div :key="selectedConversationId" hidden>
              <input ref="picker" type="file" accept=".jpg,.jpeg,.png,.gif,.webp,.mp4,.mov,.m4v,.webm,.pdf,.docx,.xlsx,.pptx,.zip,.txt,.md" @change="pickFile" />
              <input ref="photo" type="file" accept="image/*" capture="environment" @change="pickFile" />
              <input ref="movie" type="file" accept="video/*" capture="environment" @change="pickFile" />
              <input ref="album" type="file" accept="image/*,video/*" @change="pickFile" />
            </div>
            <dialog ref="attachmentMenu" class="attachment-menu" aria-label="选择附件" @click.self="attachmentMenu.close()">
              <div>
                <button type="button" @click="chooseSource(photo)">拍照</button>
                <button type="button" @click="chooseSource(movie)">录像</button>
                <button type="button" @click="chooseSource(album)">相册</button>
                <button type="button" @click="chooseSource(picker)">文件</button>
                <button type="button" @click="attachmentMenu.close()">取消</button>
              </div>
            </dialog>
            <button v-show="(!recording || holding) && (!mobile || !showSend)" type="button" class="icon-button attach" aria-label="选择图片或文件" :title="fileHint"
              :disabled="!!recording || sendingMessage || loadingMessages" @click="openAttachments">
              <svg v-if="mobile" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
                <circle cx="12" cy="12" r="9" /><path d="M7 12h10M12 7v10" />
              </svg>
              <svg v-else width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                <path d="M21 11 12 20a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.5-8.5" />
              </svg>
            </button>
            <div v-show="!recording || holding" class="composer-input">
              <div v-if="replyTo" class="quote pending-quote">
                <span>{{ quoteText(replyTo) }}</span>
                <button type="button" aria-label="取消引用" @click="cancelReply">×</button>
              </div>
              <div v-if="pendingAnnotatedReply" class="chosen-file annotated-reply-chip">
                <img :src="pendingAnnotatedReply.image.url" alt="待发送批注图" />
                <span>批注回复图 · {{ pendingAnnotatedReply.file.name }}</span>
                <button type="button" class="btn-soft" :disabled="sendingMessage" @click="sendPendingAnnotatedReply">发送批注图</button>
                <button type="button" aria-label="取消批注回复" @click="clearPendingAnnotatedReply">×</button>
              </div>
              <div v-if="pendingFile" class="chosen-file">
                <MessageVideo v-if="pendingVideo" :file="pendingFile" :signal="media.signal" @open="stopAudio" />
                <img v-else-if="pendingImage" :src="pendingImage.url" alt="待发送图片" />
                <label v-if="pendingVideo" class="original-option">
                  <input v-model="originalVideo" type="checkbox" />原画
                </label>
                <label v-else-if="pendingImage" class="original-option">
                  <input v-model="pendingImage.original" type="checkbox" />原图
                </label>
                <a v-if="pendingImage" role="button" tabindex="0" class="mini-edit-btn" @click.prevent="openAnnotateForPending">打码/标注</a>
                <button v-if="isVoice(pendingFile)" class="voice-play" type="button" @click="playVoice(pendingFile)">
                  {{ playing === 'preview' ? '暂停' : '试听' }} {{ voiceSeconds(pendingFile) }}″
                </button>
                <span v-else-if="!pendingVideo" :title="pendingFile.name">{{ pendingFile.name }}</span>
                <span v-if="extraPendingImages.length" class="queue-count-badge">共 {{ 1 + extraPendingImages.length }} 张图片</span>
                <button type="button" aria-label="移除附件" @click="removeAttachment">×</button>
              </div>
              <div v-if="extraPendingImages.length" class="chosen-image-queue">
                <div v-for="(item, idx) in extraPendingImages" :key="item.image.url" class="queue-thumb">
                  <img :src="item.image.url" :alt="item.file.name" />
                  <button type="button" aria-label="移除图片" @click="removeQueuedImage(idx)">×</button>
                </div>
              </div>
              <button v-if="voiceMode" type="button" class="hold-button"
                :disabled="sendingMessage || loadingMessages" @contextmenu.prevent
                @pointerdown.prevent="beginHold" @pointermove.prevent="moveHold" @pointerup.prevent="endHold"
                @pointercancel="cancelVoice" @lostpointercapture="lostHold">
                {{ holding ? cancelling ? '松开取消' : '松开发送' : '按住说话' }}
              </button>
              <textarea v-show="!voiceMode"
                ref="editor"
                v-model="messageInput"
                maxlength="1000"
                rows="1"
                aria-label="撰写私信"
                placeholder="输入消息… 键入 / 可唤出常用语"
                @input="onComposerInput"
                @paste="pasteFile"
                @keydown.enter="handleEnter"
              ></textarea>
              <span class="composer-meta">
                <small>
                  <button type="button" class="send-mode-btn" @click="toggleSendKeyMode">
                    {{ ctrlEnterSend ? 'Ctrl + Enter 发送' : 'Enter 发送，Shift + Enter 换行' }}
                  </button>
                </small>
                <b>{{ remainingChars }} / 1000</b>
              </span>
            </div>
            <button v-show="!recording && (!mobile || showSend)" ref="sendButton" @mousedown.prevent class="btn-primary" type="submit" :disabled="sendDisabled">
              {{ sendingMessage ? '发送中...' : isVoice(pendingFile) ? '发语音' : pendingVideo ? '发视频' : pendingFile ? '发附件' : '发送' }}
            </button>
          </form>
        </template>
      </section>
    </div>
    <MessageProfile v-if="contact" :contact="contact" @close="contact = null" />
    <MessageAnnotateModal
      :visible="annotateState.open"
      :image-url="annotateState.url"
      :title="annotateState.title"
      :confirm-text="annotateState.confirmText"
      @close="annotateState.open = false"
      @confirm="onAnnotateConfirm"
    />
    <MessageDialogs
      :conversation-id="selectedConversationId"
      :counterparty="activeConversation?.remarkName || activeConversation?.otherUsername || '对方'"
      :conversations="conversations"
      :new-chat-open="newChatOpen"
      :card-modal-open="cardModalOpen"
      :search-drawer-open="searchDrawerOpen"
      :profile-drawer-open="profileDrawerOpen"
      :profile-card="profileCard"
      :settings-open="settingsOpen"
      :user-settings="userSettings"
      :quick-replies="quickReplies"
      :ai-modal-open="aiModalOpen"
      :ai-initial-text="aiInitialText"
      :report-target="reportTarget"
      :forward-modal-open="forwardModalOpen"
      :forward-mode="forwardMode"
      :reader-text="readerText"
      @close-new-chat="newChatOpen = false"
      @start-chat="startChatWithUser"
      @close-card-modal="cardModalOpen = false"
      @send-card="sendCardPayload"
      @close-search-drawer="searchDrawerOpen = false"
      @jump-message="jumpToMessage"
      @close-profile-drawer="profileDrawerOpen = false"
      @save-remark="saveProfileRemark"
      @toggle-block="toggleBlockUser"
      @close-settings="settingsOpen = false"
      @save-settings="saveUserSettings"
      @add-quick-reply="addQuickReplyItem"
      @delete-quick-reply="deleteQuickReplyItem"
      @jump-starred="jumpToStarred"
      @unblocked="onUserUnblocked"
      @close-ai="aiModalOpen = false"
      @close-report="reportTarget = null"
      @submit-report="submitReportMessage"
      @close-forward="forwardModalOpen = false"
      @confirm-forward="confirmForwardTo"
      @close-reader="readerText = ''"
    />
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { gsap } from 'gsap'
import { useRoute, useRouter } from 'vue-router'
import { unheard, useMessageVoice } from '../utils/messageVoice'
import { prepareImage } from '../utils/messageImage'
import { compressVideo, videoProgress } from '../utils/messageVideo'
import { videoThumbnail } from '../utils/videoThumbnail'
import MessageProfile from '../components/MessageProfile.vue'
import MessageVideo from '../components/MessageVideo.vue'
import MessageAttachment from '../components/MessageAttachment.vue'
import MessageCard from '../components/MessageCard.vue'
import MessageAnnotateModal from '../components/MessageAnnotateModal.vue'
import MessageDialogs from '../components/MessageDialogs.vue'
import AppIcon from '../components/AppIcon.vue'
import { api } from '../api'
import { getRole, getToken, getAuthChangedEventName } from '../utils/auth'
import { notify } from '../utils/toast'
import StickerPicker from '../components/StickerPicker.vue'
import PrivateChatHistory from '../components/PrivateChatHistory.vue'
import SocialModal from '../components/SocialModal.vue'
import { normalizeMediaUrl } from '../utils/url'
import {
  REACTION_EMOJIS,
  formatWechatDateLabel,
  isGroupedWithPrevious,
  loadStickerPacks,
  parseSiteLinkCard,
  resolveBuiltinStickerUrl,
  suggestStickersByText,
  tokenizeMessageText
} from '../utils/messageRich'

const route = useRoute()
const router = useRouter()
const defaultAvatar = '/fallback/avatar.svg'
const myAvatar = ref(defaultAvatar)
let profileSequence = 0
function fallbackAvatar(event) {
  const img = event.currentTarget
  if (img.getAttribute('src') !== defaultAvatar) img.src = defaultAvatar
}
const MESSAGE_PAGE_SIZE = 30
const CONVERSATION_PAGE_SIZE = 20
const POLL_INTERVAL_MS = 10000
const ACTIVE_INTERVAL_MS = 2500
let pendingReceipt = 0
let lastActivity = Date.now()
function markActive() { lastActivity = Date.now() }

const conversations = ref([])
const messages = ref([])
const selectedConversationId = ref(null)
const currentUserId = ref(null)
const loadingConversations = ref(false)
const loadingMessages = ref(false)
const loadingMoreMessages = ref(false)
const sendingMessage = ref(false)
const conversationError = ref('')
const messageError = ref('')
const olderError = ref('')
const sendError = ref('')
const editor = ref(null)
const drafts = reactive(new Map())
const historyOpen = ref(false), sparkOpen = ref(false), spark = ref(null), sparkDetail = ref(null), sparkBurst = ref(false)
let lastSparkPollAt = 0, sparkSequence = 0, prevSparkTodayState = null
const sparkHint = computed(() => ({
  BOTH: '今天已续上，继续保持！', MINE: '你今天发过消息了，等对方也发一条即可续上。',
  THEIRS: '对方今天发过消息了，你发一条就能点亮今日火花！', NONE: '今天双方都还没有发消息，快去打个招呼吧。'
})[spark.value?.todayState])
async function updateSpark() {
  const id = selectedConversationId.value
  if (!id || document.hidden || disposed || !ownerToken || ownerToken !== getToken()) return
  const request = ++sparkSequence
  lastSparkPollAt = Date.now()
  try {
    const result = await api.privateConversationSpark?.(id)
    if (request === sparkSequence && !disposed && id === selectedConversationId.value && ownerToken === getToken()
      && Number.isInteger(result?.days) && ['BOTH','MINE','THEIRS','NONE'].includes(result.todayState)) {
      if (prevSparkTodayState && prevSparkTodayState !== 'BOTH' && result.todayState === 'BOTH') {
        sparkBurst.value = true
        setTimeout(() => { sparkBurst.value = false }, 1200)
      }
      prevSparkTodayState = result.todayState
      spark.value = result
    }
    const detail = await api.privateConversationSparkDetail?.(id)
    if (request === sparkSequence && !disposed && id === selectedConversationId.value && ownerToken === getToken() && detail) {
      sparkDetail.value = detail
    }
  } catch { /* The chat itself works even if the optional spark is unavailable. */ }
}
function openSparkModal() {
  sparkOpen.value = true
  if (selectedConversationId.value && !sparkDetail.value) void updateSpark()
}
async function sendQuickText(rawText, { refreshSpark = false } = {}) {
  const text = String(rawText || '').trim()
  if (!text || !selectedConversationId.value || disposed || quickSending.value) return false
  const context = captureThread()
  quickSending.value = true
  sendError.value = ''
  try {
    const res = await api.sendPrivateMessage(context.id, { content: text })
    if (!isCurrentThread(context)) return false
    const msg = res?.message || res
    if (msg?.messageId) {
      const follow = isNearBottom()
      mergeMessages([msg])
      // A send response confirms one row, not the intervening message history.
      if (follow) await scrollToBottom(context)
    }
    if (isCurrentThread(context)) {
      if (refreshSpark) void updateSpark()
      await refreshThreadSummary(() => isCurrentThread(context))
    }
    return true
  } catch (error) {
    if (isCurrentThread(context)) sendError.value = error?.message || '发送失败，请重试'
    return false
  } finally {
    quickSending.value = false
  }
}
async function igniteSparkWith(prompt) {
  sparkOpen.value = false
  if (!selectedConversationId.value) return
  await sendQuickText(prompt, { refreshSpark: true })
}
watch(selectedConversationId, () => {
  ++sparkSequence
  prevSparkTodayState = null
  spark.value = null; sparkDetail.value = null; historyOpen.value = false; sparkOpen.value = false
  void updateSpark()
})
const replyTo = ref(null)
const stickersOpen = ref(false)
const savingSticker = ref(false)
const quickSending = ref(false)
let ownerToken = getToken()
let ownerRole = getRole()
let switchingAccount = false
const pendingImage = ref(null)
const extraPendingImages = ref([])
const pendingAnnotatedReply = ref(null)
const failedQueues = new Map()
const imageBatch = ref(null)
const thumbnails = new Map()
const galleryImages = computed(() => messages.value.filter(m => m.messageType === 'image' && m.messageId))
const picker = ref(null)
const photo = ref(null)
const movie = ref(null)
const album = ref(null)
const attachmentMenu = ref(null)
const pendingFile = ref(null)
const originalVideo = ref(false)
const videoTypes = {
  '.mp4': ['video/mp4'],
  '.mov': ['video/quicktime'],
  '.m4v': ['video/mp4', 'video/x-m4v'],
  '.webm': ['video/webm']
}

const pendingVideo = computed(() => pendingFile.value?.type.startsWith('video/'))
const fileHint = '支持 MP4、MOV、M4V、WebM（最多 2 GiB）、JPG、JPEG、PNG、GIF、WebP（最多 10 MiB）和 PDF、DOCX、XLSX、PPTX、ZIP、UTF-8 TXT / MD（最多 20 MiB）'
const messageInput = ref('')
const conversationKeyword = ref('')
const unreadOnly = ref(false)
const activeTab = ref('all')
const conversationTabs = [
  { key: 'all', label: '全部' },
  { key: 'unread', label: '未读' },
  { key: 'pinned', label: '置顶' },
  { key: 'admin', label: '官方' },
  { key: 'stranger', label: '陌生人' }
]
const hasConversationFilters = computed(() => unreadOnly.value || activeTab.value !== 'all' || Boolean(conversationKeyword.value.trim()))
function clearConversationFilters() {
  conversationKeyword.value = ''
  unreadOnly.value = false
  activeTab.value = 'all'
  return loadConversations({ keepSelection: true, resetPage: true })
}
function switchConversationTab(tabKey) {
  if (activeTab.value === tabKey) return
  activeTab.value = tabKey
  loadConversations({ keepSelection: true, resetPage: true })
}

// Upgraded PM interactive state
const openConvMenuId = ref(null)
const newChatOpen = ref(false)
const cardModalOpen = ref(false)
const searchDrawerOpen = ref(false)
const profileDrawerOpen = ref(false)
const profileCard = ref(null)
const settingsOpen = ref(false)
const defaultUserSettings = () => ({ allowStrangerMode: 'LIMITED', nudgeSuffix: '的滑板', chatTheme: 'clean', inAppBanner: true, desktopNotify: false, soundEnabled: false })
const userSettings = ref(defaultUserSettings())
const chatTheme = computed(() => userSettings.value?.chatTheme || 'clean')
const quickReplies = ref([])
const quickReplyPopupOpen = ref(false)
const aiModalOpen = ref(false)
const aiInitialText = ref('')
const reportTarget = ref(null)
const readerText = ref('')
const reactionPickerMsgId = ref(null)
const highlightedMessageId = ref(null)
const firstUnreadMessageId = ref(null)
const viewingHistoricalContext = ref(false)
const contextMenu = reactive({ x: 0, y: 0, tip: 0, above: false, message: null })
const bubbleMenu = ref(null)
let longPress = null
let contextJumpSequence = 0
let profileCardSequence = 0
let extrasLoadSequence = 0
let sseGapPending = false
let gapResumeCursor = null
let gapHeadId = 0
let gapNeedHeadCheck = false

function hashIdentity(token, role) {
  const input = `${role || ''}:${token || ''}`
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}
function identityNamespace(token = ownerToken, role = ownerRole) {
  return hashIdentity(token || '__anon__', role || '')
}
function draftStorageKey(token = ownerToken, role = ownerRole) {
  return `skate_pm_drafts_${identityNamespace(token, role)}`
}
function clearAllDraftStorage() {
  try {
    const keys = []
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i)
      if (k && k.startsWith('skate_pm_drafts_')) keys.push(k)
    }
    for (const k of keys) sessionStorage.removeItem(k)
  } catch { /* ignore */ }
}
function persistDrafts(targetToken = ownerToken, targetRole = ownerRole) {
  if (switchingAccount) return
  const key = draftStorageKey(targetToken, targetRole)
  if (!key) return
  try {
    const map = {}
    for (const [k, v] of drafts.entries()) {
      if (v && String(v).trim()) map[String(k)] = String(v)
    }
    if (selectedConversationId.value && messageInput.value && messageInput.value.trim()) {
      map[String(selectedConversationId.value)] = messageInput.value
    } else if (selectedConversationId.value) {
      delete map[String(selectedConversationId.value)]
    }
    if (Object.keys(map).length) sessionStorage.setItem(key, JSON.stringify(map))
    else sessionStorage.removeItem(key)
  } catch { /* ignore storage quota */ }
}
function restoreDrafts(targetToken = ownerToken, targetRole = ownerRole) {
  drafts.clear()
  const key = draftStorageKey(targetToken, targetRole)
  if (!key) return
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed)) {
        const cid = Number(k)
        if (cid > 0 && typeof v === 'string' && v.trim()) drafts.set(cid, v)
      }
    }
  } catch { /* ignore */ }
}
function failedQueueKey(conversationId, token = ownerToken, role = ownerRole) {
  const ns = identityNamespace(token, role)
  return ns && conversationId ? `${ns}:${Number(conversationId)}` : ''
}
function unsentImageRow({ file, image }) {
  return {
    ...buildOptimisticMessage('[图片]'),
    messageType: 'image', file, photo: image, replyTo: null,
    attachment: { fileName: file.name, size: file.size },
    deliveryStatus: 'failed'
  }
}
function saveFailedQueueFor(conversationId, leaving = false) {
  const key = failedQueueKey(conversationId)
  if (!key) return
  const failed = messages.value.filter(
    m => m.deliveryStatus === 'failed' && !m.cancelledByUser && (!m.conversationId || Number(m.conversationId) === Number(conversationId))
  )
  // Park only files that never started. An interrupted request may already have succeeded.
  if (leaving && imageBatch.value) failed.push(...imageBatch.value.map(unsentImageRow))
  if (failed.length) failedQueues.set(key, failed.map(m => leaving && m.photo
    ? { ...m, photo: { original: m.photo.original } }
    : { ...m }))
  else failedQueues.delete(key)
}
function dismissCancelledMessage(clientId) {
  messages.value = messages.value.filter(m => m.clientId !== clientId)
}
const menuActions = computed(() => {
  const m = contextMenu.message
  if (!m) return []
  const items = [
    { label: '复制内容', text: '复制', run: () => copyMessage(m),
      icon: 'M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM16 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 1 2' },
    { label: '引用回复', text: '引用', run: () => reply(m),
      icon: 'M10 5 3 11l7 6v-4c5.3 0 8.4 1.3 11 6-.4-7.2-4.1-10.5-11-11Z' },
    { label: '快捷表态', text: '表态', run: () => toggleReactionPicker(m.messageId),
      icon: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8.5 9.5v1m7-1v1M8 14a4.8 4.8 0 0 0 8 0' },
    { label: m.starred ? '取消收藏' : '收藏消息', text: m.starred ? '取消收藏' : '收藏', run: () => toggleStar(m),
      icon: 'm12 2.5 3 6 6.5 1-4.7 4.6 1.1 6.6L12 17.6l-5.9 3.1 1.1-6.6-4.7-4.6 6.5-1Z' },
    { label: '多选转发', text: '多选', run: () => enterMultiSelect(m.messageId),
      icon: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM7.5 12l3 3 6-6' }
  ]
  if (!m.messageType || m.messageType === 'text') {
    items.push({ label: '问 AI 教练', text: '问 AI', run: () => openAiCoach(m),
      icon: 'M10 4c1.2 6 2.6 7.4 8.5 8.5C12.6 13.6 11.2 15 10 21c-1.2-6-2.6-7.4-8.5-8.5C7.4 11.4 8.8 10 10 4ZM19 2v6m-3-3h6' })
  }
  if (!isMine(m)) {
    if (['image', 'sticker'].includes(m.messageType)) {
      items.push({ label: '收藏表情', text: '存表情', disabled: savingSticker.value, run: () => saveSticker(m),
        icon: 'M12 21H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v6M8 9v1m7-1v1m-8 4q2 2.5 5 2M18 14v8m-4-4h8' })
    }
    items.push({ label: '举报消息', text: '举报', run: () => { reportTarget.value = m },
      icon: 'M5 22V4c5-4 9 4 15 0v10c-6 4-10-4-15 0' })
  }
  return items
})
async function openContextMenu(event, message) {
  cancelLongPress()
  if (!message.messageId || multiSelectMode.value) return
  const keyboard = event.type === 'keydown' || (!event.clientX && !event.clientY)
  const rect = event.currentTarget?.getBoundingClientRect()
  reactionPickerMsgId.value = null
  contextMenu.message = message
  await nextTick()
  const menu = bubbleMenu.value
  if (!menu) return
  const width = menu.offsetWidth
  const height = menu.offsetHeight
  const anchor = rect && (keyboard || rect.width < width) ? (rect.left + rect.right) / 2 : event.clientX
  const top = rect?.top ?? event.clientY
  const bottom = rect?.bottom ?? event.clientY
  contextMenu.above = top >= height + 20
  const y = contextMenu.above ? top - height - 10 : bottom + 10
  contextMenu.x = Math.max(8, Math.min(anchor - width / 2, window.innerWidth - width - 8))
  contextMenu.tip = Math.max(18, Math.min(anchor - contextMenu.x, width - 18))
  contextMenu.y = Math.max(8, Math.min(y, window.innerHeight - height - 8))
  if (keyboard) menu.querySelector('button')?.focus({ preventScroll: true })
}
function closeContextMenu() {
  contextMenu.message = null
}
function dismissMessageActions(event) {
  if (event.type === 'keydown' && event.key !== 'Escape') return
  closeContextMenu()
  if (!event.target?.closest?.('.reaction-picker')) reactionPickerMsgId.value = null
}
function startLongPress(event, message) {
  cancelLongPress()
  if (!message.messageId || multiSelectMode.value || event.pointerType === 'mouse' || event.isPrimary === false) return
  const { clientX, clientY, currentTarget } = event
  longPress = { clientX, clientY, timer: window.setTimeout(() => {
    openContextMenu({ clientX, clientY, currentTarget }, message)
  }, 500) }
}
function checkLongPress(event) {
  if (longPress && Math.hypot(event.clientX - longPress.clientX, event.clientY - longPress.clientY) > 10) cancelLongPress()
}
function cancelLongPress() {
  if (longPress) clearTimeout(longPress.timer)
  longPress = null
}
function suppressLongPressClick(event) {
  if (!contextMenu.message) return
  event.preventDefault()
  event.stopPropagation()
}
let draftRevision = 0
watch(messageInput, () => {
  draftRevision++
  if (!disposed && !switchingAccount && ownerToken === getToken() && ownerRole === getRole()) {
    persistDrafts()
  }
})
const typingActive = ref(false)
let typingClearTimer = null
let lastTypingSentAt = 0
const nudgedAvatar = ref(false)
const dragActive = ref(false)
const ctrlEnterSend = ref(false)
try { ctrlEnterSend.value = localStorage.getItem('skatehub_pm_ctrl_enter') === '1' } catch {}
const sidebarWidth = ref(0)
try {
  const savedW = Number(localStorage.getItem('skatehub_pm_sidebar_w'))
  if (savedW >= 260 && savedW <= 440) sidebarWidth.value = savedW
} catch {}
const layoutGridStyle = computed(() => (sidebarWidth.value && !mobile.value ? { gridTemplateColumns: `${sidebarWidth.value}px minmax(0, 1fr)` } : {}))

const stickerManifest = ref(null)
const suggestedStickers = ref([])
const detectedSiteCard = computed(() => parseSiteLinkCard(messageInput.value))
const multiSelectMode = ref(false)
const selectedMessageIds = reactive(new Set())
const forwardModalOpen = ref(false)
const forwardMode = ref('merge')
const annotateState = reactive({ open: false, url: '', title: '图片批注 / 打码', confirmText: '使用此图', replyMessage: null })
const icebreakers = ['你好！经常在哪个板场滑？', '看到你的动态，交流一下练招心得～', '周末有空一起刷街吗？']
const failedMessagesCount = computed(() => messages.value.filter(m => m.deliveryStatus === 'failed' && !m.cancelledByUser).length)

function isGroupedRow(index) {
  if (index <= 0) return false
  return isGroupedWithPrevious(messages.value[index - 1], messages.value[index])
}

function toggleSendKeyMode() {
  ctrlEnterSend.value = !ctrlEnterSend.value
  try { localStorage.setItem('skatehub_pm_ctrl_enter', ctrlEnterSend.value ? '1' : '0') } catch {}
}

function startResizeSidebar(e) {
  if (mobile.value) return
  const startX = e.clientX
  const startW = conversationList.value?.getBoundingClientRect().width || 320
  const onMove = ev => {
    const next = Math.min(440, Math.max(260, Math.round(startW + (ev.clientX - startX))))
    sidebarWidth.value = next
  }
  const onUp = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    try { localStorage.setItem('skatehub_pm_sidebar_w', String(sidebarWidth.value)) } catch {}
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}

function toggleConvMenu(cid) {
  openConvMenuId.value = openConvMenuId.value === cid ? null : cid
}

async function updateConvPref(conv, patch) {
  openConvMenuId.value = null
  try {
    await api.updateConversationPref?.(conv.conversationId, patch)
    await refreshConversations()
  } catch (e) { notify(e?.message || '更新会话设置失败', 'error') }
}

async function hideConversation(conv) {
  openConvMenuId.value = null
  try {
    await api.updateConversationPref?.(conv.conversationId, { hidden: true })
    if (Number(selectedConversationId.value) === Number(conv.conversationId)) {
      changeThread(null)
      router.push('/messages')
    }
    await refreshConversations()
  } catch (e) { notify(e?.message || '隐藏会话失败', 'error') }
}

async function markAllConversationsRead() {
  try {
    await api.readAllPrivateConversations?.()
    notify('已全部标为已读', 'success')
    await refreshConversations()
  } catch (e) { notify(e?.message || '操作失败', 'error') }
}

async function startChatWithUser(userId) {
  newChatOpen.value = false
  try {
    const conv = await api.createConversation({ targetUserId: userId })
    if (conv?.conversationId) {
      await loadConversations({ keepSelection: false, resetPage: true })
      await selectConversation(conv.conversationId)
    }
  } catch (e) { notify(e?.message || '发起私信失败', 'error') }
}

async function openProfileDrawer() {
  if (!selectedConversationId.value) return
  const context = captureThread()
  const req = ++profileCardSequence
  profileDrawerOpen.value = true
  profileCard.value = null
  try {
    const card = await api.privateProfileCard?.(context.id)
    if (!isCurrentThread(context) || req !== profileCardSequence) return
    profileCard.value = card || null
  } catch {
    if (isCurrentThread(context) && req === profileCardSequence) profileCard.value = null
  }
}

async function saveProfileRemark(patch) {
  if (!selectedConversationId.value) return
  try {
    await api.updateConversationPref?.(selectedConversationId.value, patch)
    notify('已保存备注与分组', 'success')
    await openProfileDrawer()
    await refreshConversations()
  } catch (e) { notify(e?.message || '保存失败', 'error') }
}

async function toggleBlockUser(card) {
  if (!card?.userId) return
  try {
    if (card.blockedByMe) {
      await api.unblockPrivateUser?.(card.userId)
      notify('已解除拉黑', 'success')
    } else {
      await api.blockPrivateUser?.(card.userId)
      notify('已拉黑对方', 'success')
    }
    await openProfileDrawer()
    await refreshConversations()
  } catch (e) { notify(e?.message || '操作失败', 'error') }
}

async function saveUserSettings(next) {
  try {
    const saved = await api.updatePrivateSettings?.(next)
    if (saved) {
      userSettings.value = saved
      window.dispatchEvent(new CustomEvent('skatehub:pm-settings-updated', { detail: saved }))
    }
    settingsOpen.value = false
    notify('私信设置已保存', 'success')
  } catch (e) { notify(e?.message || '保存设置失败', 'error') }
}

async function addQuickReplyItem(item) {
  try {
    const created = await api.addQuickReply?.(item)
    if (created) quickReplies.value.push(created)
  } catch (e) { notify(e?.message || '添加常用语失败', 'error') }
}

async function deleteQuickReplyItem(replyId) {
  try {
    await api.removeQuickReply?.(replyId)
    quickReplies.value = quickReplies.value.filter(r => r.replyId !== replyId)
  } catch (e) { notify(e?.message || '删除常用语失败', 'error') }
}

function insertQuickReply(qr) {
  messageInput.value = qr.content
  quickReplyPopupOpen.value = false
  nextTick(() => editor.value?.focus())
}

async function loadOptionalPmExtras() {
  const token = ownerToken
  if (!token) return
  const req = ++extrasLoadSequence
  try {
    const s = await api.privateSettings?.()
    if (!disposed && req === extrasLoadSequence && token === getToken() && s) userSettings.value = s
  } catch { /* optional */ }
  try {
    const q = await api.privateQuickReplies?.()
    if (!disposed && req === extrasLoadSequence && token === getToken() && Array.isArray(q)) quickReplies.value = q
  } catch { /* optional */ }
  loadStickerPacks().then(m => {
    if (!disposed) stickerManifest.value = m
  })
}

async function sendRichSticker(sticker) {
  stickersOpen.value = false
  suggestedStickers.value = []
  if (!selectedConversationId.value || sendingMessage.value) return
  const context = captureThread()
  sendingMessage.value = true
  sendError.value = ''
  try {
    const res = await api.sendPrivateMessage(context.id, {
      messageType: 'sticker',
      payload: sticker.source === 'personal'
        ? { source: 'personal', stickerId: sticker.stickerId }
        : { source: 'builtin', pack: sticker.pack, key: sticker.key, label: sticker.label },
      ...(replyTo.value?.messageId ? { replyToMessageId: replyTo.value.messageId } : {})
    })
    if (!isCurrentThread(context)) return
    replyTo.value = null
    const msg = res?.message || res
    if (msg?.messageId) {
      mergeMessages([msg])
      await scrollToBottom(context)
      await refreshThreadSummary(() => isCurrentThread(context))
    }
  } catch (e) {
    if (isCurrentThread(context)) sendError.value = e?.message || '表情发送失败'
  } finally {
    if (isCurrentThread(context)) sendingMessage.value = false
  }
}

function sendSuggestedSticker(st) {
  messageInput.value = ''
  suggestedStickers.value = []
  sendRichSticker({ source: 'builtin', ...st })
}

function insertInlineEmoji(code) {
  const el = editor.value
  if (el && typeof el.selectionStart === 'number') {
    const start = el.selectionStart
    const end = el.selectionEnd
    messageInput.value = messageInput.value.slice(0, start) + code + messageInput.value.slice(end)
    nextTick(() => {
      el.focus()
      const pos = start + code.length
      el.setSelectionRange?.(pos, pos)
    })
  } else {
    messageInput.value += code
  }
}

async function sendCardPayload(payload) {
  cardModalOpen.value = false
  if (!selectedConversationId.value || sendingMessage.value) return
  const context = captureThread()
  sendingMessage.value = true
  sendError.value = ''
  try {
    const res = await api.sendPrivateMessage(context.id, {
      messageType: 'card',
      payload
    })
    if (!isCurrentThread(context)) return
    const msg = res?.message || res
    if (msg?.messageId) {
      mergeMessages([msg])
      await scrollToBottom(context)
      await refreshThreadSummary(() => isCurrentThread(context))
    }
  } catch (e) {
    if (isCurrentThread(context)) sendError.value = e?.message || '卡片发送失败'
  } finally {
    if (isCurrentThread(context)) sendingMessage.value = false
  }
}

function sendDetectedSiteCard() {
  if (!detectedSiteCard.value) return
  const { cardType, refId } = detectedSiteCard.value
  messageInput.value = ''
  sendCardPayload({ cardType, refId })
}

async function handleCardAction({ message, action }) {
  if (!selectedConversationId.value || !message?.messageId) return
  try {
    const updated = await api.privateCardAction?.(selectedConversationId.value, message.messageId, action)
    if (updated?.messageId) {
      messages.value = messages.value.map(m => (m.messageId === updated.messageId ? { ...m, payload: updated.payload } : m))
      notify('已更新约滑状态', 'success')
    }
  } catch (e) { notify(e?.message || '响应失败', 'error') }
}

let avatarClickTimer = null
function onAvatarClick(event, conversation, mine) {
  if (mine) return showContact(event, conversation, true)
  const target = event.currentTarget
  clearTimeout(avatarClickTimer)
  avatarClickTimer = window.setTimeout(() => {
    avatarClickTimer = null
    showContact({ currentTarget: target }, conversation, false)
  }, 220)
}
function onAvatarDblClick() {
  clearTimeout(avatarClickTimer)
  avatarClickTimer = null
  void triggerNudge()
}

async function triggerNudge() {
  if (!selectedConversationId.value) return
  nudgedAvatar.value = true
  setTimeout(() => { nudgedAvatar.value = false }, 500)
  try {
    const context = captureThread()
    const res = await api.privateNudge?.(context.id)
    if (!isCurrentThread(context)) return
    const msg = res?.message || res
    if (msg?.messageId) {
      mergeMessages([msg])
      await scrollToBottom()
    }
  } catch (e) { notify(e?.message || '拍一拍暂不可用', 'error') }
}

function toggleReactionPicker(messageId) {
  reactionPickerMsgId.value = reactionPickerMsgId.value === messageId ? null : messageId
}

async function toggleReaction(message, emoji) {
  reactionPickerMsgId.value = null
  if (!selectedConversationId.value || !message?.messageId) return
  try {
    const summary = await api.toggleMessageReaction?.(selectedConversationId.value, message.messageId, emoji)
    if (Array.isArray(summary)) {
      message.reactions = summary
    }
  } catch (e) { notify(e?.message || '表态失败', 'error') }
}

async function copyMessage(message) {
  const txt = message.content || ''
  try {
    await navigator.clipboard?.writeText(txt)
    notify('已复制消息文本', 'success')
  } catch { notify('复制失败，请手动选中复制', 'error') }
}

async function toggleStar(message) {
  if (!selectedConversationId.value || !message?.messageId) return
  try {
    if (message.starred) {
      await api.unstarPrivateMessage?.(selectedConversationId.value, message.messageId)
      message.starred = false
      notify('已取消收藏', 'success')
    } else {
      await api.starPrivateMessage?.(selectedConversationId.value, message.messageId)
      message.starred = true
      notify('已收藏消息', 'success')
    }
  } catch (e) { notify(e?.message || '收藏操作失败', 'error') }
}

function openAiCoach(message) {
  aiInitialText.value = message.content || ''
  aiModalOpen.value = true
}

function openReader(content) {
  if (content && String(content).trim()) readerText.value = String(content)
}

async function submitReportMessage({ reason, detail }) {
  if (!selectedConversationId.value || !reportTarget.value?.messageId) return
  try {
    await api.reportPrivateMessage?.(selectedConversationId.value, reportTarget.value.messageId, { reason, detail })
    reportTarget.value = null
    notify('举报已提交，管理员将尽快核查', 'success')
  } catch (e) { notify(e?.message || '举报提交失败', 'error') }
}

async function jumpToMessage(messageId) {
  searchDrawerOpen.value = false
  const context = captureThread()
  const req = ++contextJumpSequence
  let row = messageScroller.value?.querySelector(`[data-message-id="${messageId}"]`)
  if (!row && context.id && api.privateMessageContext) {
    try {
      const ctx = await api.privateMessageContext(context.id, messageId)
      if (!isCurrentThread(context) || req !== contextJumpSequence) return
      if (Array.isArray(ctx) && ctx.length) {
        messages.value = ctx
        nextBeforeMessageId.value = ctx[0]?.messageId ?? null
        hasMoreMessages.value = ctx.length >= 15
        viewingHistoricalContext.value = true
        await nextTick()
        if (!isCurrentThread(context) || req !== contextJumpSequence) return
        row = messageScroller.value?.querySelector(`[data-message-id="${messageId}"]`)
      }
    } catch { /* fallback */ }
  }
  if (!isCurrentThread(context) || req !== contextJumpSequence) return
  if (row) {
    row.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    highlightedMessageId.value = messageId
    setTimeout(() => { if (highlightedMessageId.value === messageId) highlightedMessageId.value = null }, 2000)
  }
}

async function returnToLatestMessages() {
  viewingHistoricalContext.value = false
  if (selectedConversationId.value) await loadMessages(selectedConversationId.value)
}

async function jumpToStarred(st) {
  settingsOpen.value = false
  if (Number(st.conversationId) !== Number(selectedConversationId.value)) {
    await selectConversation(st.conversationId)
  }
  await jumpToMessage(st.messageId)
}

function onUserUnblocked() {
  refreshConversations()
}

function enterMultiSelect(msgId) {
  multiSelectMode.value = true
  selectedMessageIds.clear()
  if (msgId) selectedMessageIds.add(msgId)
}

function toggleSelectMessage(msgId) {
  if (selectedMessageIds.has(msgId)) selectedMessageIds.delete(msgId)
  else if (selectedMessageIds.size < 20) selectedMessageIds.add(msgId)
  else notify('单次最多选择 20 条消息', 'error')
}

function exitMultiSelect() {
  multiSelectMode.value = false
  selectedMessageIds.clear()
}

function openForwardModal(mode) {
  forwardMode.value = mode
  forwardModalOpen.value = true
}

async function confirmForwardTo(targetConversationId) {
  forwardModalOpen.value = false
  const context = captureThread()
  const ids = [...selectedMessageIds]
  if (!ids.length || !context.id) return
  try {
    if (forwardMode.value === 'merge') {
      await api.sendPrivateMessage(targetConversationId, {
        messageType: 'forward',
        sourceConversationId: Number(context.id),
        forwardMessageIds: ids
      })
    } else {
      const chosen = messages.value.filter(m => ids.includes(m.messageId))
      let okCount = 0
      let failCount = 0
      for (const m of chosen) {
        if (!isCurrentThread(context)) return
        try {
          await api.sendPrivateMessage(targetConversationId, {
            messageType: 'forward_item',
            sourceConversationId: Number(context.id),
            forwardMessageIds: [m.messageId]
          })
          okCount += 1
        } catch {
          failCount += 1
        }
      }
      if (!isCurrentThread(context)) return
      if (failCount > 0 && okCount > 0) {
        notify(`转发完成：成功 ${okCount} 条，失败 ${failCount} 条`, 'error')
      } else if (failCount > 0) {
        notify('转发失败，请检查对方私信权限后重试', 'error')
      } else {
        notify('转发成功', 'success')
        exitMultiSelect()
      }
      await refreshConversations()
      return
    }
    if (!isCurrentThread(context)) return
    notify('转发成功', 'success')
    exitMultiSelect()
    await refreshConversations()
  } catch (e) { notify(e?.message || '转发失败', 'error') }
}

async function starSelectedMessages() {
  const context = captureThread()
  if (!context.id) return
  const ids = [...selectedMessageIds]
  let failed = 0
  for (const id of ids) {
    if (!isCurrentThread(context)) return
    try {
      await api.starPrivateMessage?.(context.id, id)
      const target = messages.value.find(m => m.messageId === id)
      if (target) target.starred = true
    } catch {
      failed += 1
    }
  }
  if (!isCurrentThread(context)) return
  if (failed === 0) {
    notify('已批量收藏选中消息', 'success')
    exitMultiSelect()
  } else if (failed < ids.length) {
    notify(`部分收藏失败（${failed}/${ids.length} 条失败）`, 'error')
  } else {
    notify('收藏失败，请稍后重试', 'error')
  }
}

function exportLongImage() {
  const chosen = messages.value.filter(m => selectedMessageIds.has(m.messageId))
  if (!chosen.length) return
  const canvas = document.createElement('canvas')
  const width = 640
  const padX = 24
  const maxTextW = width - padX * 2
  const lineStep = 22
  const ctxMeasure = canvas.getContext('2d')
  ctxMeasure.font = '14px sans-serif'
  const blocks = []
  for (const m of chosen) {
    const who = isMine(m) ? '滑手 A' : '滑手 B'
    const clean = String(m.content || '')
      .replace(/1[3-9]\d{9}/g, '[手机号已脱敏]')
      .replace(/[\w.-]+@[\w.-]+\.\w+/g, '[邮箱已脱敏]')
    const full = `${who}：${clean}`
    const wrapped = []
    let line = ''
    for (const ch of Array.from(full)) {
      const next = line + ch
      if (ctxMeasure.measureText(next).width > maxTextW && line) {
        wrapped.push(line)
        line = ch
      } else {
        line = next
      }
    }
    if (line) wrapped.push(line)
    blocks.push({ mine: isMine(m), lines: wrapped })
  }
  const totalLines = blocks.reduce((acc, b) => acc + b.lines.length + 1, 0)
  canvas.width = width
  canvas.height = 84 + totalLines * lineStep
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#0f172a'
  ctx.font = 'bold 18px sans-serif'
  ctx.fillText('SkateHub 聊天记录快照（已自动脱敏）', padX, 38)
  ctx.font = '14px sans-serif'
  let y = 74
  for (const block of blocks) {
    ctx.fillStyle = block.mine ? '#0f766e' : '#334155'
    for (const l of block.lines) {
      ctx.fillText(l, padX, y)
      y += lineStep
    }
    y += lineStep
  }
  canvas.toBlob(blob => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `skatehub-chat-${Date.now()}.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    exitMultiSelect()
  }, 'image/png')
}

function openAnnotateForPending() {
  if (!pendingImage.value?.url) return
  annotateState.url = pendingImage.value.url
  annotateState.title = '发送前编辑 / 马赛克打码'
  annotateState.confirmText = '应用到待发送图片'
  annotateState.replyMessage = null
  annotateState.context = captureThread()
  annotateState.open = true
}

function openAnnotateFromMessage({ message, url }) {
  annotateState.url = url
  annotateState.title = '动作图红笔批注回复'
  annotateState.confirmText = '作为批注图回复'
  annotateState.replyMessage = message
  annotateState.context = captureThread()
  annotateState.open = true
}

function clearPendingAnnotatedReply() {
  try { pendingAnnotatedReply.value?.image?.dispose() } catch { /* ignore in teardown */ }
  pendingAnnotatedReply.value = null
}

async function sendPendingAnnotatedReply() {
  const item = pendingAnnotatedReply.value
  if (!item || !selectedConversationId.value || sendingMessage.value) return
  pendingAnnotatedReply.value = null
  const context = captureThread()
  const prevReply = replyTo.value
  replyTo.value = item.replyQuote
  try {
    await sendOptimistic('', null, item.file, item.image)
  } finally {
    if (isCurrentThread(context) && !replyTo.value && prevReply) replyTo.value = prevReply
  }
}

function onAnnotateConfirm(file) {
  const ctx = annotateState.context
  const replyMsg = annotateState.replyMessage
  annotateState.open = false
  if (ctx && !isCurrentThread(ctx)) return
  if (replyMsg) {
    if (pendingFile.value) {
      // Preserve existing staged file/document untouched; keep annotated reply separate with bound quote
      clearPendingAnnotatedReply()
      const chars = Array.from(replyMsg.content || '')
      const preview = replyMsg.messageType === 'video' ? '[视频]' : replyMsg.messageType === 'voice' ? '[语音]' : replyMsg.messageType === 'image' ? '[图片]'
        : replyMsg.messageType === 'file' ? '[文件] ' + (replyMsg.attachment?.fileName || '')
          : chars.slice(0, 80).join('') + (chars.length > 80 ? '…' : '')
      pendingAnnotatedReply.value = {
        file,
        image: prepareImage(file, media.signal),
        replyQuote: { messageId: replyMsg.messageId, mine: isMine(replyMsg), preview }
      }
      notify('已保留原待发文件，批注图已放入批注回复区', 'info')
      return
    }
    reply(replyMsg)
    clearAttachment()
    stageAttachment([file])
    return
  }
  if (!pendingImage.value || pendingImage.value.url !== annotateState.url) return
  const edited = validateSingleAttachmentFile(file)
  if (edited.error || !edited.image) {
    sendError.value = edited.error || fileHint
    return
  }
  const previous = pendingImage.value
  pendingFile.value = edited.file
  pendingImage.value = prepareImage(edited.file, media.signal)
  pendingImage.value.original = previous.original
  previous.dispose()
  sendError.value = ''
}

async function sendIcebreaker(text) {
  await sendQuickText(text)
}

async function retryAllFailed() {
  const batchCtx = captureThread()
  if (!batchCtx.id) return
  const snapshot = messages.value.filter(
    m => m.deliveryStatus === 'failed' && !m.cancelledByUser && (!m.conversationId || Number(m.conversationId) === Number(batchCtx.id))
  )
  for (const m of snapshot) {
    if (!isCurrentThread(batchCtx)) break
    await retryMessage(m)
  }
}

function onComposerInput() {
  const val = messageInput.value
  quickReplyPopupOpen.value = val.startsWith('/') && quickReplies.value.length > 0
  if (stickerManifest.value && val.trim().length > 0 && val.trim().length <= 10 && !val.startsWith('/')) {
    suggestedStickers.value = suggestStickersByText(val, stickerManifest.value, 3)
  } else {
    suggestedStickers.value = []
  }
  const now = Date.now()
  if (selectedConversationId.value && val.trim() && now - lastTypingSentAt > 2500) {
    lastTypingSentAt = now
    api.privateTyping?.(selectedConversationId.value).catch(() => {})
  }
}

function onDragEnter(e) {
  if (e.dataTransfer?.types?.includes('Files')) dragActive.value = true
}
function onDragLeave(e) {
  if (e.currentTarget === e.target) dragActive.value = false
}

function handleSseEvent(event) {
  const { name, payload } = event?.detail || {}
  if (!name || !payload || disposed) return
  if (name === 'conversation.typing' && Number(payload.conversationId) === Number(selectedConversationId.value)) {
    typingActive.value = true
    clearTimeout(typingClearTimer)
    typingClearTimer = window.setTimeout(() => { typingActive.value = false }, Number(payload.ttlMs) || 5000)
  } else if (name === 'message.created' || name === 'nudge.created') {
    if (Number(payload.conversationId) === Number(selectedConversationId.value) && payload.message) {
      typingActive.value = false
      const incomingId = Number(payload.message.messageId) || 0
      // Never bump syncedThrough from a single SSE push; mark gapPending until paginated backfill bridges it!
      if (incomingId > syncedThrough) {
        sseGapPending = true
        if (gapResumeCursor != null && incomingId > gapHeadId) {
          gapNeedHeadCheck = true
        }
      }
      const wasAtBottom = isNearBottom()
      const added = mergeMessages([payload.message])
      if (added) {
        if (wasAtBottom) scrollToBottom()
        else hasNewMessages.value = true
        if (spark.value?.todayState !== 'BOTH') void updateSpark()
      }
      if (!sseGapPending) {
        const ctx = captureThread()
        void markVisibleMessagesRead(ctx, () => isCurrentThread(ctx))
      }
    }
    void refreshConversations()
  } else if (name === 'message.reaction' && Number(payload.conversationId) === Number(selectedConversationId.value)) {
    const target = messages.value.find(m => Number(m.messageId) === Number(payload.messageId))
    if (target) target.reactions = payload.reactions || []
  } else if (name === 'card.updated' && Number(payload.conversationId) === Number(selectedConversationId.value) && payload.message) {
    const target = messages.value.find(m => Number(m.messageId) === Number(payload.message.messageId))
    if (target) target.payload = payload.message.payload
  } else if (name === 'conversation.read' && Number(payload.conversationId) === Number(selectedConversationId.value)) {
    const cursor = Number(payload.lastReadMessageId) || 0
    for (const m of messages.value) {
      if (isMine(m) && m.messageId && (!cursor || Number(m.messageId) <= cursor)) m.readStatus = '1'
    }
  }
}
const conversationPage = ref(1)
const conversationTotal = ref(0)
const hasMoreConversations = ref(false)
const nextBeforeMessageId = ref(null)
const hasMoreMessages = ref(false)
const hasNewMessages = ref(false)
const pageRoot = ref(null)
const conversationList = ref(null)
const threadPanel = ref(null)
const messageScroller = ref(null)
const sendButton = ref(null)
let pollTimer = null
let disposed = false
let threadEpoch = 0
let messageLoadSequence = 0
let conversationLoadSequence = 0
let conversationRequestSequence = 0
let syncedThrough = 0
let confirmedReadId = 0
let readingThrough = 0
let pollInFlight = false
let pollFailureReported = false

const voiceMode = ref(false)
const mobile = ref(window.innerWidth <= 760)
const { recording, seconds, playing, audible, startRecording, stopRecording, cancelVoice, playVoice, stopAudio,
  beginHold, moveHold, endHold, lostHold, cancelling, levels, holding } =
  useMessageVoice(pendingFile, sendError, messages, file => {
    if (ownerToken && ownerToken === getToken() && selectedConversationId.value && !disposed) sendOptimistic('[语音]', null, file)
  })

function switchVoice() {
  if (!mobile.value) return startRecording()
  stickersOpen.value = false
  voiceMode.value = !voiceMode.value
  if (!voiceMode.value) nextTick(() => editor.value?.focus())
}

function toggleStickers() {
  voiceMode.value = false
  stickersOpen.value = !stickersOpen.value
  if (!stickersOpen.value) nextTick(() => editor.value?.focus())
}

function resizeComposer() {
  const narrow = window.innerWidth <= 760
  if (narrow !== mobile.value) {
    cancelVoice()
    voiceMode.value = false
    mobile.value = narrow
  }
}
const isVoice = file => file?.name === 'voice.wav' && file.type === 'audio/wav'
const voiceSeconds = file => Math.ceil((file.size - 44) / 32000)

function captureThread() { return { id: selectedConversationId.value, epoch: threadEpoch } }
function isCurrentThread(context) {
  return !disposed && ownerToken === getToken() && ownerRole === getRole() && context.epoch === threadEpoch && context.id === selectedConversationId.value
}
let media = new AbortController()
function changeThread(id, { skipPersist = false } = {}) {
  contact.value = null
  markActive()
  voiceMode.value = false
  media.abort()
  thumbnails.clear()
  media = new AbortController()
  if (attachmentMenu.value?.open) attachmentMenu.value.close()
  cancelVoice()
  if (!skipPersist && !switchingAccount) {
    if (selectedConversationId.value) saveFailedQueueFor(selectedConversationId.value, true)
    if (selectedConversationId.value && messageInput.value.trim()) drafts.set(Number(selectedConversationId.value), messageInput.value)
    else if (selectedConversationId.value) drafts.delete(Number(selectedConversationId.value))
    messageInput.value = drafts.get(Number(id)) || ''
    drafts.delete(Number(id))
    persistDrafts()
  }
  imageBatch.value = null
  clearAttachment()
  clearPendingAnnotatedReply()
  replyTo.value = null
  stickersOpen.value = false
  savingSticker.value = false
  openConvMenuId.value = null
  reactionPickerMsgId.value = null
  multiSelectMode.value = false
  selectedMessageIds.clear()
  suggestedStickers.value = []
  quickReplyPopupOpen.value = false
  typingActive.value = false
  firstUnreadMessageId.value = null
  highlightedMessageId.value = null
  viewingHistoricalContext.value = false
  annotateState.open = false
  profileCard.value = null
  cancelLongPress()
  closeContextMenu()
  sseGapPending = false
  gapResumeCursor = null
  gapHeadId = 0
  gapNeedHeadCheck = false
  ++contextJumpSequence
  ++profileCardSequence
  ++threadEpoch
  ++messageLoadSequence
  pendingReceipt = syncedThrough = confirmedReadId = readingThrough = 0
  olderError.value = ''
  selectedConversationId.value = id
  messages.value = []
  nextBeforeMessageId.value = null
  hasMoreMessages.value = false
  loadingMessages.value = false
  loadingMoreMessages.value = false
  sendingMessage.value = false
  messageError.value = ''
  sendError.value = ''
  hasNewMessages.value = false
}

const activeConversation = computed(() => {
  const selectedId = Number(selectedConversationId.value)
  return conversations.value.find(item => Number(item.conversationId) === selectedId) || null
})

const remainingChars = computed(() => messageInput.value.length)
const showSend = computed(() => !!pendingFile.value || (!voiceMode.value && !!messageInput.value.trim()))
const sendDisabled = computed(() => !!recording.value || !!imageBatch.value || sendingMessage.value || loadingMessages.value ||
  (!pendingFile.value && (!messageInput.value.trim() || messageInput.value.length > 1000)))

function quoteText(quote) {
  if (quote.available === false) return '原消息不可用'
  const author = quote.mine ? '我' : activeConversation.value?.otherUsername || '对方'
  return `${author}：${quote.preview}`
}

function reply(message) {
  const follow = isNearBottom()
  const chars = Array.from(message.content || '')
  const preview = message.messageType === 'video' ? '[视频]' : message.messageType === 'voice' ? '[语音]' : message.messageType === 'image' ? '[图片]'
    : message.messageType === 'file' ? '[文件] ' + message.attachment.fileName
      : chars.slice(0, 80).join('') + (chars.length > 80 ? '…' : '')
  replyTo.value = { messageId: message.messageId, mine: isMine(message), preview }
  editor.value.focus({ preventScroll: true })
  if (follow) scrollToBottom()
}

function cancelReply() {
  replyTo.value = null
  sendError.value = ''
  editor.value.focus()
}

function selectSticker(file) {
  stickersOpen.value = false
  stageAttachment([file])
}

async function saveSticker(message) {
  if (savingSticker.value) return
  const context = captureThread()
  savingSticker.value = true
  try {
    if (message.messageType === 'sticker' && message.payload?.source === 'builtin') {
      const url = resolveBuiltinStickerUrl(message.payload.pack, message.payload.key)
      if (!url) throw new Error('表情地址无效')
      const res = await fetch(url, { mode: 'same-origin' })
      if (!res.ok) throw new Error('表情加载失败')
      const blob = await res.blob()
      const file = new File([blob], `${message.payload.key || 'sticker'}.png`, { type: blob.type || 'image/png' })
      await api.addSticker(file)
    } else {
      await api.saveMessageSticker(context.id, message.messageId)
    }
    if (isCurrentThread(context)) notify('已添加到我的表情', 'success')
  } catch (error) {
    if (isCurrentThread(context)) notify(error.message || '收藏失败，请重试', 'error')
  } finally {
    if (isCurrentThread(context)) savingSticker.value = false
  }
}

function clearAttachment() {
  if (isVoice(pendingFile.value)) stopAudio()
  try { pendingImage.value?.dispose() } catch { /* ignore in teardown */ }
  pendingImage.value = null
  pendingFile.value = null
  originalVideo.value = false
  for (const item of extraPendingImages.value) {
    try { item.image?.dispose() } catch { /* ignore in teardown */ }
  }
  extraPendingImages.value = []
}

function removeQueuedImage(index) {
  const [removed] = extraPendingImages.value.splice(index, 1)
  removed?.image?.dispose()
  sendError.value = ''
}

function removeAttachment() {
  clearAttachment()
  sendError.value = ''
  editor.value.focus()
}

function openAttachments() {
  if (pendingFile.value) {
    sendError.value = '请先发送或移除当前附件'
    return
  }
  if (window.matchMedia('(max-width: 760px)').matches) attachmentMenu.value.showModal()
  else picker.value.click()
}

function chooseSource(input) {
  attachmentMenu.value.close()
  input.click()
}

function pickFile(event) {
  if (![picker, photo, movie, album].some(input => input.value === event.target)) return
  stageAttachment(event.target.files)
  event.target.value = ''
}

function pasteFile(event) {
  const files = event.clipboardData?.files
  if (!files?.length) return
  event.preventDefault()
  stageAttachment(files)
}

function allowFileDrop(event) {
  if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
}

function dropFiles(event) {
  dragActive.value = false
  const files = event.dataTransfer?.files
  if (!files?.length) return
  event.preventDefault()
  stageAttachment(files)
}

function validateSingleAttachmentFile(rawFile) {
  let file = rawFile
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  const image = ['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(ext)
  const video = videoTypes[ext]
  const mime = file.type.split(';')[0].trim().toLowerCase()
  if (!file.size) return { error: '不能发送空文件' }
  if (file.name.length > 150 || /[\\/\p{Cc}]/u.test(file.name)) return { error: '请使用不含路径和控制字符的文件名，最多 150 个字符' }
  if (['.heic', '.heif'].includes(ext) || /^image\/hei[cf]/.test(mime)) return { error: '暂不支持 HEIC / HEIF，请选择 JPEG 或 PNG 图片' }
  if (video ? mime && !video.includes(mime) : mime.startsWith('video/')) return { error: '视频格式与扩展名不匹配' }
  if (!picker.value.accept.split(',').includes(ext) || file.size > (video ? 2048 : image ? 10 : 20) * 1048576) return { error: fileHint }
  if (video && (!mime || file.type !== mime)) file = new File([file], file.name, { type: mime || video[0], lastModified: file.lastModified })
  return { file, image, video }
}

function stageAttachment(files) {
  const list = Array.from(files || [])
  if (recording.value || !list.length || !selectedConversationId.value || loadingMessages.value || sendingMessage.value) return
  editor.value.focus()
  if (list.length > 1) {
    const validated = list.map(validateSingleAttachmentFile)
    if (!validated.every(v => !v.error && v.image)) {
      const firstErr = validated.find(v => v.error)?.error
      sendError.value = validated.some(v => !v.image && !v.error) ? '一次只能发送一个附件' : (firstErr || '一次只能发送一个附件')
      return
    }
    if (pendingFile.value && !pendingImage.value) {
      sendError.value = '请先发送或移除当前附件'
      return
    }
    const existingCount = (pendingImage.value ? 1 : 0) + extraPendingImages.value.length
    if (existingCount + validated.length > 5) {
      sendError.value = '一次最多同时发送 5 张图片'
      return
    }
    sendError.value = ''
    const follow = isNearBottom()
    voiceMode.value = false
    for (const v of validated) {
      if (!pendingFile.value) {
        pendingFile.value = v.file
        pendingImage.value = prepareImage(v.file, media.signal)
      } else {
        extraPendingImages.value.push({ file: v.file, image: prepareImage(v.file, media.signal) })
      }
    }
    if (follow) scrollToBottom()
    return
  }
  const single = validateSingleAttachmentFile(list[0])
  if (pendingFile.value) {
    if (pendingImage.value && !single.error && single.image) {
      if (1 + extraPendingImages.value.length >= 5) {
        sendError.value = '一次最多同时发送 5 张图片'
        return
      }
      sendError.value = ''
      extraPendingImages.value.push({ file: single.file, image: prepareImage(single.file, media.signal) })
      return
    }
    sendError.value = '请先发送或移除当前附件'
    return
  }
  sendError.value = ''
  if (single.error) {
    sendError.value = single.error
    return
  }
  const follow = isNearBottom()
  voiceMode.value = false
  pendingFile.value = single.file
  if (single.image) pendingImage.value = prepareImage(single.file, media.signal)
  if (follow) scrollToBottom()
}

function handleEnter(event) {
  if (event.isComposing || event.keyCode === 229 || event.target.composing) return
  if (ctrlEnterSend.value) {
    if (!(event.ctrlKey || event.metaKey)) return
  } else if (event.shiftKey) {
    return
  }
  event.preventDefault()
  if (!event.repeat) sendMessage()
}

function normalizeList(value) {
  if (Array.isArray(value)) return value
  if (Array.isArray(value?.list)) return value.list
  return []
}

function normalizeConversationPage(value) {
  return {
    list: normalizeList(value),
    total: Number(value?.total ?? normalizeList(value).length),
    totalPages: Number(value?.totalPages ?? 1)
  }
}

function normalizeMessagePage(value) {
  return {
    list: normalizeList(value),
    nextBeforeMessageId: value?.nextBeforeMessageId ?? null,
    hasMore: Boolean(value?.hasMore)
  }
}

function normalizeConversationId(value) {
  const id = Number(value)
  return Number.isFinite(id) && id > 0 ? id : null
}

const shanghai = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
})

function messageTime(value) {
  // Legacy offset-free values are already Shanghai wall time.
  const iso = String(value || '').replace(' ', 'T')
  const stamp = Date.parse(/(Z|[+-]\d\d:\d\d)$/i.test(iso) ? iso : iso + '+08:00')
  if (!Number.isFinite(stamp)) return { date: '', time: '' }
  const [date, time] = shanghai.format(stamp).split(' ')
  return { date, time }
}

const today = ref(messageTime(new Date().toISOString()).date)
const times = computed(() => messages.value.map(message => messageTime(message.createTime)))

function formatConversationTime(value) {
  const { date, time } = messageTime(value)
  if (date === today.value) return time
  return date.slice(0, 4) === today.value.slice(0, 4) ? date.slice(5) : date
}

const contact = ref(null)
function showContact(event, conversation, mine = false) {
  if (recording.value || (!mine && !conversation) || ownerToken !== getToken()) return
  event.currentTarget.focus({ preventScroll: true })
  contact.value = { mine, conversation, avatar: mine ? myAvatar.value : avatarFor(conversation) }
}

function avatarFor(conversation) {
  return normalizeMediaUrl(conversation?.otherAvatar) || defaultAvatar
}

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

function scopedElements(selector) {
  return pageRoot.value ? gsap.utils.toArray(selector, pageRoot.value) : []
}

function animatePageEnter() {
  if (prefersReducedMotion()) return
  const conversationItems = scopedElements('.conversation-item').slice(0, 8)
  const header = scopedElements('.messages-header')
  const timeline = gsap.timeline({ defaults: { ease: 'power2.out' } })

  timeline
    .from(header, { y: 6, duration: 0.20 }, 0)
    .from(conversationList.value, { x: -8, duration: 0.22 }, 0.04)
  if (!mobile.value) timeline.from(threadPanel.value, { y: 8, duration: 0.24 }, 0.08)

  if (conversationItems.length) {
    timeline.from(conversationItems, { y: 5, duration: 0.18, stagger: 0.025 }, 0.12)
  }
}

function animateThreadSwitch() {
  if (mobile.value || prefersReducedMotion() || !threadPanel.value) return
  // The messages and editor may already be onscreen while the read receipt completes.
  // Animate the heading only; never blank or move the conversation or focused editor.
  gsap.fromTo(
    scopedElements('.thread-header'),
    { y: 4 },
    { y: 0, duration: 0.18, ease: 'power2.out', overwrite: 'auto' }
  )
}

function animateSendPress() {
  if (prefersReducedMotion() || !sendButton.value) return
  gsap.fromTo(
    sendButton.value,
    { scale: 0.96 },
    { scale: 1, duration: 0.18, ease: 'back.out(2.2)', overwrite: 'auto' }
  )
}

function isMine(message) {
  if (typeof message.mine === 'boolean') return message.mine
  // Legacy rows without mine belong to user-to-user conversations only.
  if (getRole() === 'ADMIN' || activeConversation.value?.otherRole === 'ADMIN') {
    return message.senderRole === getRole()
  }
  if (currentUserId.value != null) {
    return Number(message.senderId) === Number(currentUserId.value)
  }
  return activeConversation.value
    ? Number(message.senderId) !== Number(activeConversation.value.otherUserId)
    : false
}

function isNearBottom() {
  const el = messageScroller.value
  return !!el && el.scrollHeight - el.scrollTop - el.clientHeight < 96
}

function scrollToBottom(context = captureThread()) {
  return nextTick(() => {
    if (!isCurrentThread(context)) return
    if (messageScroller.value) messageScroller.value.scrollTop = messageScroller.value.scrollHeight
    hasNewMessages.value = false
  })
}

function applyReceipts(incoming) {
  const lastReadId = incoming.reduce((id, item) =>
    isMine(item) && item.readStatus === '1' ? Math.max(id, Number(item.messageId)) : id, 0)
  if (lastReadId) {
    for (const item of messages.value) {
      if (item.messageId && Number(item.messageId) <= lastReadId && isMine(item) && item.readStatus !== '1') {
        item.readStatus = '1'
      }
    }
  }
  return lastReadId
}

function mergeMessages(incoming) {
  const existing = new Map(messages.value.map(item => [String(item.messageId), item]))
  const fresh = incoming.filter(item => {
    const id = String(item.messageId)
    const row = existing.get(id)
    if (row && item.voiceListened === true) row.voiceListened = true
    if (row && item.replyTo?.available === false) row.replyTo = item.replyTo
    if (row || (!sseGapPending && Number(item.messageId) <= syncedThrough)) return false
    existing.set(id, item)
    return true
  })
  if (fresh.length) {
    messages.value = [...messages.value, ...fresh].sort((a, b) =>
      Number(a.messageId || Infinity) - Number(b.messageId || Infinity))
  }
  return fresh.length
}

// A send response alone cannot establish that intervening messages were fetched.
async function pollMessages(id, current) {
  const pages = []
  const MAX_POLL_PAGES = 10
  let bridged = false
  let contiguousThrough = 0

  if (gapResumeCursor != null) {
    // Continue closing an unfinished historical gap using the server's cursor across rounds.
    let beforeMessageId = gapResumeCursor
    let tailClosed = false
    while (pages.length < MAX_POLL_PAGES) {
      const page = normalizeMessagePage(await api.privateMessages(id, { beforeMessageId, size: MESSAGE_PAGE_SIZE }))
      if (!current()) return null
      pages.push(page.list)
      const reachedSynced = page.list.some(item => Number(item.messageId) <= syncedThrough)
      if (!page.hasMore || reachedSynced) {
        tailClosed = true
        break
      }
      const cursor = Number(page.nextBeforeMessageId)
      if (!cursor || cursor >= beforeMessageId) throw new Error('消息分页游标无效')
      beforeMessageId = cursor
    }
    if (!tailClosed) {
      gapResumeCursor = beforeMessageId
      return { list: pages.reverse().flat(), bridged: false, contiguousThrough: 0 }
    }
    // Tail back to syncedThrough is now contiguous up to gapHeadId!
    const closedHead = gapHeadId
    gapResumeCursor = null
    contiguousThrough = closedHead
    // Check head with remaining budget (if any) to catch messages that arrived during backfill.
    if (pages.length < MAX_POLL_PAGES) {
      const headPages = []
      let headBefore
      let headRoundTop = closedHead
      let headBridged = false
      while (pages.length + headPages.length < MAX_POLL_PAGES) {
        const params = { size: MESSAGE_PAGE_SIZE }
        if (headBefore) params.beforeMessageId = headBefore
        const page = normalizeMessagePage(await api.privateMessages(id, params))
        if (!current()) return null
        if (!headPages.length) headRoundTop = Math.max(closedHead, Number(page.list.at(-1)?.messageId) || 0)
        headPages.push(page.list)
        const reachedHead = page.list.some(item => Number(item.messageId) <= closedHead)
        if (!page.hasMore || reachedHead) {
          headBridged = true
          break
        }
        const cursor = Number(page.nextBeforeMessageId)
        if (!cursor || cursor >= (headBefore || Infinity)) throw new Error('消息分页游标无效')
        headBefore = cursor
      }
      if (headBridged) {
        bridged = true
        gapHeadId = 0
        gapNeedHeadCheck = false
        contiguousThrough = Math.max(closedHead, headRoundTop)
      } else {
        gapResumeCursor = headBefore
        gapHeadId = headRoundTop
        gapNeedHeadCheck = false
        bridged = false
      }
      const combined = [...pages.reverse().flat(), ...headPages.reverse().flat()]
      return { list: combined, bridged, contiguousThrough }
    }
    // Page budget exactly hit when closing tail: safe to advance syncedThrough to closedHead,
    // and only clear sseGapPending if no newer SSE event arrived above closedHead.
    bridged = !gapNeedHeadCheck
    if (bridged) gapHeadId = 0
    return { list: pages.reverse().flat(), bridged, contiguousThrough }
  }

  let beforeMessageId
  let roundHeadId = 0
  do {
    const params = { size: MESSAGE_PAGE_SIZE }
    if (beforeMessageId) params.beforeMessageId = beforeMessageId
    const page = normalizeMessagePage(await api.privateMessages(id, params))
    if (!current()) return null
    if (!pages.length) roundHeadId = Number(page.list.at(-1)?.messageId) || 0
    pages.push(page.list)
    const reachedSynced = page.list.some(item => Number(item.messageId) <= syncedThrough)
    if (!page.hasMore || reachedSynced) {
      bridged = true
      contiguousThrough = Math.max(syncedThrough, roundHeadId)
      break
    }
    const cursor = Number(page.nextBeforeMessageId)
    if (!cursor || cursor >= (beforeMessageId || Infinity)) throw new Error('消息分页游标无效')
    if (pages.length >= MAX_POLL_PAGES) {
      gapResumeCursor = cursor
      gapHeadId = roundHeadId
      gapNeedHeadCheck = false
      break
    }
    beforeMessageId = cursor
  } while (true)
  return { list: pages.reverse().flat(), bridged, contiguousThrough }
}

async function refreshOlderReceipt(id, firstFetchedId, lastReadId, current) {
  // One exclusive cursor targets the newest pending outgoing row outside this poll.
  const index = messages.value.findLastIndex(item => isMine(item) && item.readStatus === '0' &&
    Number(item.messageId) > lastReadId && Number(item.messageId) < firstFetchedId)
  if (index < 0) return
  const beforeMessageId = messages.value[index + 1]?.messageId || firstFetchedId
  const page = normalizeMessagePage(await api.privateMessages(id, { beforeMessageId, size: MESSAGE_PAGE_SIZE }))
  if (current()) applyReceipts(page.list)
}

function handleMessageScroll() {
  cancelLongPress()
  if (isNearBottom()) {
    hasNewMessages.value = false
  }
}

async function loadCurrentUser() {
  const request = ++profileSequence
  const role = getRole()
  try {
    const user = await (role === 'ADMIN' ? api.adminProfile() : api.profile())
    if (disposed || request !== profileSequence || ownerToken !== getToken() || role !== getRole()) return
    currentUserId.value = role === 'ADMIN' ? null : user?.userId ?? null
    myAvatar.value = normalizeMediaUrl(user?.avatar) || defaultAvatar
  } catch {
    // Keep the last known identity on transient failures.
  }
}

async function refreshConversations(options = {}) {
  const mergeTop = !options.append && !options.page && conversationPage.value > 1
  const page = options.page || (mergeTop ? 1 : conversationPage.value)
  const request = ++conversationRequestSequence
  const current = () => !disposed && request === conversationRequestSequence && (!options.guard || options.guard())
  let data
  try {
    const params = { page, size: CONVERSATION_PAGE_SIZE, keyword: conversationKeyword.value.trim(), unreadOnly: unreadOnly.value }
    if (activeTab.value && activeTab.value !== 'all') params.tab = activeTab.value
    data = await api.privateConversations(params)
  } catch (error) {
    if (!current()) return false
    throw error
  }
  if (!current()) return false
  const result = normalizeConversationPage(data)
  conversationTotal.value = result.total
  if (mergeTop) {
    hasMoreConversations.value = conversationPage.value < result.totalPages
    const freshIds = new Set(result.list.map(item => String(item.conversationId)))
    const tail = conversations.value.filter(item => !freshIds.has(String(item.conversationId)))
    conversations.value = [...result.list, ...tail]
  } else {
    hasMoreConversations.value = page < result.totalPages
    conversationPage.value = page
    conversations.value = options.append
      ? [...new Map([...conversations.value, ...result.list].map(item => [String(item.conversationId), item])).values()]
      : result.list
  }
  await nextTick()
  if (!current()) return false
  return true
}

async function loadConversations(options = {}) {
  if (options.resetPage) conversationPage.value = 1
  const request = ++conversationLoadSequence
  const context = captureThread()
  const current = () => request === conversationLoadSequence && isCurrentThread(context)
  loadingConversations.value = true
  conversationError.value = ''
  try {
    if (!await refreshConversations({ page: conversationPage.value, guard: current }) || !current()) return
    const routeConversationId = normalizeConversationId(route.params.conversationId)
    const keptConversationId = options.keepSelection ? normalizeConversationId(selectedConversationId.value) : null
    const nextConversationId = routeConversationId || keptConversationId
    if (nextConversationId) await selectConversation(nextConversationId, { syncRoute: Boolean(routeConversationId), skipConversationRefresh: true })
    else changeThread(null)
  } catch (error) {
    if (current()) conversationError.value = error?.message || '会话加载失败，请稍后重试'
  } finally {
    if (!disposed && request === conversationLoadSequence) loadingConversations.value = false
  }
}

async function loadMoreConversations() {
  if (loadingConversations.value || !hasMoreConversations.value) return
  const request = ++conversationLoadSequence
  const current = () => !disposed && request === conversationLoadSequence
  const nextPage = conversationPage.value + 1
  loadingConversations.value = true
  conversationError.value = ''
  try {
    // The page cursor is committed by refreshConversations only after a successful response.
    await refreshConversations({ page: nextPage, append: true, guard: current })
  } catch (error) {
    if (current()) conversationError.value = error?.message || '更多会话加载失败'
  } finally {
    if (current()) loadingConversations.value = false
  }
}

async function selectConversation(conversationId, options = {}) {
  const normalizedId = normalizeConversationId(conversationId)
  if (!normalizedId || disposed) return
  if (normalizedId !== selectedConversationId.value) changeThread(normalizedId)
  messageError.value = ''
  sendError.value = ''
  hasNewMessages.value = false
  if (options.syncRoute !== false && String(route.params.conversationId || '') !== String(normalizedId)) router.push(`/messages/${normalizedId}`)
  await loadMessages(normalizedId)
}

async function markVisibleMessagesRead(context, current) {
  const el = messageScroller.value
  if (!current() || sseGapPending || viewingHistoricalContext.value || contact.value || historyOpen.value || sparkOpen.value || document.hidden || loadingMessages.value || readingThrough || !isNearBottom()) return false
  const received = messages.value.findLast(item => item.messageId && !isMine(item))
  if (!received || Number(received.messageId) <= confirmedReadId || Number(received.messageId) > syncedThrough) return false
  const row = el.querySelector(`[data-message-id="${received.messageId}"]`)
  if (!row) return false
  const box = el.getBoundingClientRect()
  const rect = row.getBoundingClientRect()
  if (Math.min(box.bottom, rect.bottom, window.innerHeight) <= Math.max(box.top, rect.top, 0)) return false

  const lastReadMessageId = syncedThrough
  readingThrough = lastReadMessageId
  try {
    await api.readPrivateConversation(context.id, { lastReadMessageId })
    if (!isCurrentThread(context)) return false
    confirmedReadId = lastReadMessageId
    return true
  } catch (_) {
    // Keep the same boundary eligible on the next visible poll.
    return false
  } finally {
    if (isCurrentThread(context)) readingThrough = 0
  }
}

async function refreshThreadSummary(current) {
  try {
    if (await refreshConversations({ guard: current }) && current()) conversationError.value = ''
  } catch (error) {
    if (current()) conversationError.value = error?.message || '会话加载失败，请稍后重试'
  }
}

async function loadMessages(conversationId) {
  const normalizedId = normalizeConversationId(conversationId)
  if (!normalizedId || normalizedId !== selectedConversationId.value || disposed) return
  const context = captureThread(), request = ++messageLoadSequence
  const current = () => isCurrentThread(context) && request === messageLoadSequence
  loadingMessages.value = true
  loadingMoreMessages.value = false
  messageError.value = ''
  olderError.value = ''
  try {
    const firstPage = normalizeMessagePage(await api.privateMessages(normalizedId, { size: MESSAGE_PAGE_SIZE }))
    if (!current()) return
    let loaded = [...firstPage.list]
    let oldestCursor = firstPage.nextBeforeMessageId
    let oldestHasMore = firstPage.hasMore
    const MAX_UNREAD_PAGES = 10
    const expectedUnread = Number(activeConversation.value?.unreadCount || 0)
    const countIncomingUnread = list => list.filter(item => !isMine(item) && item.readStatus === '0').length
    let unreadPages = 1
    // Cross-page first-unread lookup: only walk back when conversation reports more unread than loaded so far.
    while (
      expectedUnread > countIncomingUnread(loaded)
      && unreadPages < MAX_UNREAD_PAGES
      && oldestHasMore
      && oldestCursor
      && loaded.length > 0
      && (isMine(loaded[0]) || loaded[0].readStatus === '0')
    ) {
      const older = normalizeMessagePage(await api.privateMessages(normalizedId, { beforeMessageId: oldestCursor, size: MESSAGE_PAGE_SIZE }))
      if (!current()) return
      if (!older.list.length) {
        oldestHasMore = false
        break
      }
      loaded = [...older.list, ...loaded]
      oldestCursor = older.nextBeforeMessageId
      oldestHasMore = older.hasMore
      unreadPages += 1
    }
    // Preserve in-flight local uploads plus saved per-identity/thread failed retry queue.
    const localPending = messages.value.filter(item => !item.messageId && item.clientId)
    const savedFailed = failedQueues.get(failedQueueKey(normalizedId)) || []
    const localIds = new Set(localPending.map(item => item.clientId))
    const restored = savedFailed.filter(item => !localIds.has(item.clientId))
    for (const row of restored) {
      if (row.photo && !row.photo.url) {
        row.photo = { ...prepareImage(row.file, media.signal), original: row.photo.original }
      }
    }
    const mergedLocal = [...localPending, ...restored]
    messages.value = [...loaded, ...mergedLocal]
    const firstUnread = loaded.find(item => !isMine(item) && item.readStatus === '0')
    firstUnreadMessageId.value = firstUnread ? firstUnread.messageId : null
    syncedThrough = Number(loaded.at(-1)?.messageId) || 0
    nextBeforeMessageId.value = oldestCursor
    hasMoreMessages.value = oldestHasMore
  } catch (error) {
    if (current()) messageError.value = error?.message || '消息加载失败，请稍后重试'
    return
  } finally {
    if (current()) loadingMessages.value = false
  }
  if (firstUnreadMessageId.value) {
    await nextTick()
    if (!current()) return
    const unreadEl = messageScroller.value?.querySelector(`[data-message-id="${firstUnreadMessageId.value}"]`)
    if (unreadEl?.scrollIntoView) unreadEl.scrollIntoView({ block: 'center' })
    else await scrollToBottom(context)
  } else {
    await scrollToBottom(context)
  }
  if (!current()) return
  await markVisibleMessagesRead(context, current)
  if (!current()) return
  animateThreadSwitch()
  await refreshThreadSummary(current)
}

async function loadOlderMessages() {
  if (!selectedConversationId.value || !hasMoreMessages.value || loadingMoreMessages.value || loadingMessages.value) return
  const context = captureThread(), load = messageLoadSequence
  const current = () => isCurrentThread(context) && load === messageLoadSequence
  const scroller = messageScroller.value
  const anchor = scroller?.querySelector('.message-row')
  loadingMoreMessages.value = true
  try {
    const page = normalizeMessagePage(await api.privateMessages(context.id, { beforeMessageId: nextBeforeMessageId.value, size: MESSAGE_PAGE_SIZE }))
    if (!current()) return
    const previousTop = anchor?.getBoundingClientRect().top
    olderError.value = ''
    messages.value = [...page.list, ...messages.value]
    nextBeforeMessageId.value = page.nextBeforeMessageId
    hasMoreMessages.value = page.hasMore
    await nextTick()
    if (current() && anchor) scroller.scrollTop += anchor.getBoundingClientRect().top - previousTop
  } catch (error) {
    if (current()) olderError.value = error?.message || '更早消息加载失败'
  } finally {
    if (current()) loadingMoreMessages.value = false
  }
}

function buildOptimisticMessage(content, existingMessage = null) {
  return {
    ...(existingMessage || {}),
    clientId: existingMessage?.clientId || `local-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    messageId: existingMessage?.messageId || null,
    conversationId: selectedConversationId.value,
    mine: true,
    replyTo: existingMessage ? existingMessage.replyTo : replyTo.value,
    senderId: currentUserId.value,
    receiverId: activeConversation.value?.otherUserId,
    content,
    readStatus: '0',
    status: 'NORMAL',
    deliveryStatus: 'sending',
    createTime: existingMessage?.createTime || new Date().toISOString()
  }
}

async function sendOptimistic(content, existingMessage = null, file = existingMessage?.file, image = existingMessage?.photo, original = existingMessage?.original) {
  const context = captureThread()
  const current = () => isCurrentThread(context)
  const followSend = isNearBottom()
  const optimistic = reactive(buildOptimisticMessage(content, existingMessage)), clientKey = optimistic.clientId
  if (!existingMessage) replyTo.value = null
  const replyToMessageId = optimistic.replyTo?.messageId
  if (file) {
    optimistic.file = file
    optimistic.attachment = { fileName: file.name, size: file.size }
    if (image) {
      image.percent = 0
      optimistic.photo = image
      optimistic.messageType = 'image'
      optimistic.content = '[图片]'
    } else if (file.type.startsWith('video/')) {
      optimistic.messageType = 'video'
      optimistic.content = '[视频]'
      optimistic.original = original
      optimistic.transfer = reactive({ text: '准备上传…', cancel: null })
    } else if (isVoice(file)) {
      optimistic.messageType = 'voice'
      optimistic.attachment.durationMs = (file.size - 44) / 32
    }
  }
  if (existingMessage) messages.value = messages.value.map(item => item.clientId === clientKey ? optimistic : item)
  else messages.value.push(optimistic)
  if (followSend) scrollToBottom(context)
  pendingReceipt = 0
  sendingMessage.value = true
  sendError.value = ''
  let sentMessage, compressed
  try {
    animateSendPress()
    let result
    if (image) {
      const { smaller, thumbnail } = await image.ready
      if (!current()) return false
      const payload = image.original || !smaller ? file : smaller
      const cover = thumbnail?.size < payload.size ? thumbnail : null
      result = await api.sendPrivateAttachment(context.id, payload, replyToMessageId, cover, {
        signal: media.signal,
        onUploadProgress({ loaded, total }) {
          if (current() && total) image.percent = Math.min(99, Math.floor(100 * loaded / total))
        }
      })
    } else if (optimistic.transfer) {
      const { transfer } = optimistic
      const { signal } = media
      const thumbnail = videoThumbnail(file, signal)
      let payload = file
      if (!original) {
        const job = new AbortController()
        transfer.text = '正在优化视频…'
        transfer.cancel = () => job.abort()
        signal.addEventListener('abort', transfer.cancel, { once: true })
        compressed = await compressVideo(file, job.signal, percent => { transfer.text = '压缩中 ' + percent + '%' })
        payload = compressed.payload
        signal.removeEventListener('abort', transfer.cancel)
        transfer.cancel = null
        if (!current()) return
        if (job.signal.aborted) {
          messages.value = messages.value.filter(item => item.clientId !== clientKey)
          pendingFile.value = file
          replyTo.value ||= optimistic.replyTo
          return
        }
      }
      transfer.text = '上传中 0%'
      const cover = await thumbnail
      if (!current()) return
      const upload = new AbortController()
      const onAbort = () => upload.abort()
      signal.addEventListener('abort', onAbort, { once: true })
      transfer.cancel = () => {
        optimistic.cancelledByUser = true
        upload.abort()
      }
      try {
        result = await api.sendPrivateAttachment(context.id, payload, replyToMessageId, cover, {
          signal: upload.signal,
          onUploadProgress(event) { if (current()) transfer.text = videoProgress(event) }
        })
      } finally {
        signal.removeEventListener('abort', onAbort)
        transfer.cancel = null
      }
    } else {
      if (!current()) return false
      if (file) {
        if (file.size > 1024) {
          const uploadController = new AbortController()
          const onMediaAbort = () => uploadController.abort()
          media.signal.addEventListener('abort', onMediaAbort, { once: true })
          optimistic.uploadPercent = 0
          optimistic.cancelledByUser = false
          optimistic.abortUpload = () => {
            optimistic.cancelledByUser = true
            uploadController.abort()
          }
          try {
            result = await api.sendPrivateAttachment(
              context.id, file, replyToMessageId, undefined,
              {
                signal: uploadController.signal,
                onUploadProgress({ loaded, total }) {
                  if (current() && total) optimistic.uploadPercent = Math.min(99, Math.floor(100 * loaded / total))
                }
              }
            )
          } finally {
            media.signal.removeEventListener('abort', onMediaAbort)
            delete optimistic.abortUpload
          }
        } else {
          result = await api.sendPrivateAttachment(context.id, file, replyToMessageId)
        }
      } else {
        result = await api.sendPrivateMessage(context.id, replyToMessageId ? { content, replyToMessageId } : { content })
      }
    }
    if (!current()) return false
    sentMessage = { ...(result?.message || result), clientId: clientKey, deliveryStatus: 'sent' }
    image?.dispose()
    if (sentMessage.messageId && spark.value?.todayState !== 'BOTH') void updateSpark()
    if (Number(sentMessage.messageId) <= pendingReceipt) sentMessage.readStatus = '1'
  } catch (error) {
    if (!current()) return false
    sendingMessage.value = false
    if (optimistic.cancelledByUser) {
      messages.value = messages.value.map(item => item.clientId === clientKey
        ? { ...item, deliveryStatus: 'cancelled', cancelledByUser: true } : item)
      saveFailedQueueFor(context.id)
      return false
    }
    const reason = error?.message || '发送失败，请重试'
    if (replyToMessageId && reason === '引用的消息不可用' && !replyTo.value && (file ? !pendingFile.value : !messageInput.value)) {
      messages.value = messages.value.filter(item => item.clientId !== clientKey)
      replyTo.value = { ...optimistic.replyTo, available: false }
      if (isVoice(file)) {
        voiceMode.value = false
        pendingFile.value = file
      } else if (image) {
        pendingFile.value = file
        pendingImage.value = image
      } else if (file) {
        stageAttachment([file])
        if (pendingVideo.value) originalVideo.value = original
      }
      else messageInput.value = content
    } else {
      messages.value = messages.value.map(item => item.clientId === clientKey ? { ...item, deliveryStatus: 'failed' } : item)
    }
    saveFailedQueueFor(context.id)
    sendError.value = reason
    return false
  } finally {
    void compressed?.dispose?.()
    if (current()) sendingMessage.value = false
  }
  const follow = isNearBottom()
  const polled = messages.value.find(item => item.messageId && String(item.messageId) === String(sentMessage.messageId))
  if (polled?.readStatus === '1') sentMessage.readStatus = '1'
  if (polled) messages.value.splice(messages.value.indexOf(polled), 1)
  const index = messages.value.findIndex(item => item.clientId === clientKey)
  if (index >= 0) messages.value.splice(index, 1, sentMessage)
  else messages.value.push(sentMessage)
  saveFailedQueueFor(context.id)
  if (follow) await scrollToBottom(context)
  if (current()) await refreshThreadSummary(current)
  return true
}

async function sendMessage() {
  const content = messageInput.value.trim()
  if (!selectedConversationId.value || sendDisabled.value) return
  const context = captureThread()
  quickReplyPopupOpen.value = false
  suggestedStickers.value = []
  if (pendingFile.value) {
    if (pendingImage.value) {
      const revision = draftRevision
      const queue = [
        { file: pendingFile.value, image: pendingImage.value },
        ...extraPendingImages.value
      ]
      pendingImage.value = null
      pendingFile.value = null
      extraPendingImages.value = []
      imageBatch.value = queue
      while (queue.length) {
        const { file, image } = queue.shift()
        const ok = await sendOptimistic('', null, file, image)
        if (!isCurrentThread(context)) return
        if (!ok) {
          messages.value.push(...queue.map(unsentImageRow))
          imageBatch.value = null
          saveFailedQueueFor(context.id)
          return
        }
      }
      imageBatch.value = null
      if (content) {
        if (draftRevision === revision) messageInput.value = ''
        await sendOptimistic(content)
      }
      return
    }
    const file = pendingFile.value
    const image = pendingImage.value
    const original = originalVideo.value
    pendingImage.value = null
    clearAttachment()
    return sendOptimistic('', null, file, image, original)
  }
  messageInput.value = ''
  await sendOptimistic(content)
}

async function retryMessage(message) {
  if (recording.value || !selectedConversationId.value || sendingMessage.value) return
  if (message?.conversationId && Number(message.conversationId) !== Number(selectedConversationId.value)) return
  await sendOptimistic(message.content, message)
}

async function pollForUpdates(summary = true) {
  const nextDate = messageTime(new Date().toISOString()).date
  const dateRolled = Boolean(today.value && nextDate && nextDate !== today.value)
  today.value = nextDate
  if (disposed || document.hidden || loadingMessages.value || loadingConversations.value || pollInFlight) return
  const context = captureThread(), load = messageLoadSequence
  const current = () => isCurrentThread(context) && load === messageLoadSequence
  pollInFlight = true
  try {
    if (summary && !await refreshConversations({ guard: current })) return
    if (!current()) return
    if (context.id) {
      if (dateRolled || Date.now() - lastSparkPollAt >= 60000) void updateSpark()
      const wasAtBottom = isNearBottom()
      const pollResult = await pollMessages(context.id, current)
      if (!current() || !pollResult || document.hidden) return
      const { list: incoming, bridged, contiguousThrough } = pollResult
      // A poll can see our new ID before POST returns. Do not render it twice or cross the gap.
      if (sendingMessage.value && incoming.some(item => Number(item.messageId) > syncedThrough &&
        isMine(item) && !messages.value.some(row => row.messageId === item.messageId))) {
        pendingReceipt = Math.max(pendingReceipt, applyReceipts(incoming))
        return
      }
      const follow = wasAtBottom && isNearBottom()
      const added = mergeMessages(incoming)
      if (contiguousThrough > syncedThrough) {
        syncedThrough = contiguousThrough
      }
      if (bridged) {
        sseGapPending = false
        syncedThrough = Math.max(syncedThrough, Number(incoming.at(-1)?.messageId) || 0)
      }
      const lastReadId = applyReceipts(incoming)
      if (added) {
        if (follow) await scrollToBottom(context)
        else {
          hasNewMessages.value = true
          await nextTick()
        }
        if (!current()) return
      }
      const acknowledged = await markVisibleMessagesRead(context, current)
      if (!current()) return
      if (summary && acknowledged) await refreshThreadSummary(current)
      if (summary && current() && incoming.length) {
        await refreshOlderReceipt(context.id, Number(incoming[0].messageId), lastReadId, current)
      }
    }
    if (current()) pollFailureReported = false
  } catch (_) {
    if (current() && !pollFailureReported) {
      pollFailureReported = true
      console.warn('[Messages] 轮询失败，将在下一周期重试。')
    }
  } finally {
    pollInFlight = false
  }
}

function startPolling() {
  stopPolling()
  markActive()
  let lastSummary = Date.now()
  pollTimer = window.setInterval(() => {
    const summary = Date.now() - lastSummary >= POLL_INTERVAL_MS
    if (!summary && (!selectedConversationId.value || Date.now() - lastActivity >= 60000)) return
    if (summary) lastSummary = Date.now()
    pollForUpdates(summary)
  }, ACTIVE_INTERVAL_MS)
}

function stopPolling() {
  if (pollTimer) {
    window.clearInterval(pollTimer)
    pollTimer = null
  }
}

function handleVisibilityChange() {
  if (document.hidden) {
    cancelVoice()
    stopPolling()
  } else {
    loadCurrentUser()
    startPolling()
    pollForUpdates()
  }
}

watch(
  () => route.params.conversationId,
  async (conversationId) => {
    const normalizedId = normalizeConversationId(conversationId)
    if (normalizedId) {
      if (normalizedId !== selectedConversationId.value) await selectConversation(normalizedId, { syncRoute: false })
    } else {
      changeThread(null)
    }
  }
)

function resetOnAccountChange() {
  const nextToken = getToken()
  const nextRole = getRole()
  if (ownerToken === nextToken && ownerRole === nextRole) return
  const prevToken = ownerToken
  const prevRole = ownerRole
  // Phase 1: persist old identity strictly to old namespace, or wipe on logout
  if (prevToken) {
    if (nextToken) {
      if (selectedConversationId.value) saveFailedQueueFor(selectedConversationId.value, true)
      persistDrafts(prevToken, prevRole)
    } else {
      clearAllDraftStorage()
      failedQueues.clear()
    }
  }
  // Phase 2: lock persistence and wipe all in-memory state before binding new identity
  switchingAccount = true
  try {
    ownerToken = nextToken
    ownerRole = nextRole
    stopPolling()
    ++conversationLoadSequence
    ++conversationRequestSequence
    ++extrasLoadSequence
    ++contextJumpSequence
    ++profileCardSequence
    ++sparkSequence
    drafts.clear()
    changeThread(null, { skipPersist: true })
    messageInput.value = ''
    conversations.value = []
    quickReplies.value = []
    userSettings.value = defaultUserSettings()
    profileCard.value = null
    profileDrawerOpen.value = false
    searchDrawerOpen.value = false
    cardModalOpen.value = false
    settingsOpen.value = false
    newChatOpen.value = false
    aiModalOpen.value = false
    reportTarget.value = null
    readerText.value = ''
    spark.value = null
    sparkDetail.value = null
    ++profileSequence
    myAvatar.value = defaultAvatar
    currentUserId.value = null
    loadingConversations.value = false
    // Phase 3: restore new identity's own drafts (never mutating new storage)
    if (ownerToken) {
      restoreDrafts(ownerToken, ownerRole)
    }
  } finally {
    switchingAccount = false
  }
  if (ownerToken) {
    router.replace('/messages')
    loadCurrentUser()
    void loadOptionalPmExtras()
    if (!document.hidden) startPolling()
  }
}

function fitKeyboard() {
  const viewport = window.visualViewport
  if (!viewport || !pageRoot.value) return
  const follow = window.innerWidth <= 760 && isNearBottom()
  pageRoot.value.style.setProperty('--chat-height', viewport.height + 'px')
  pageRoot.value.style.setProperty('--chat-top', viewport.offsetTop + 'px')
  if (follow) scrollToBottom()
}

onMounted(async () => {
  restoreDrafts()
  fitKeyboard()
  document.addEventListener('pointerdown', dismissMessageActions)
  document.addEventListener('keydown', dismissMessageActions)
  window.visualViewport?.addEventListener('resize', fitKeyboard)
  window.visualViewport?.addEventListener('scroll', fitKeyboard)
  window.addEventListener('pagehide', cancelVoice)
  window.addEventListener('blur', cancelVoice)
  window.addEventListener('resize', resizeComposer)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('skatehub:pm-sse', handleSseEvent)
  window.addEventListener('storage', resetOnAccountChange)
  window.addEventListener(getAuthChangedEventName(), resetOnAccountChange)
  const owner = ownerToken
  await loadCurrentUser()
  if (disposed || ownerToken !== owner) return
  void loadOptionalPmExtras()
  await loadConversations()
  await nextTick()
  if (disposed) return
  animatePageEnter()
  startPolling()
})

onBeforeUnmount(() => {
  persistDrafts()
  clearPendingAnnotatedReply()
  clearAttachment()
  cancelLongPress()
  document.removeEventListener('pointerdown', dismissMessageActions)
  document.removeEventListener('keydown', dismissMessageActions)
  thumbnails.clear()
  media.abort()
  window.visualViewport?.removeEventListener('resize', fitKeyboard)
  window.visualViewport?.removeEventListener('scroll', fitKeyboard)
  window.removeEventListener('pagehide', cancelVoice)
  window.removeEventListener('blur', cancelVoice)
  window.removeEventListener('resize', resizeComposer)
  cancelVoice()
  window.removeEventListener('storage', resetOnAccountChange)
  window.removeEventListener(getAuthChangedEventName(), resetOnAccountChange)
  clearAttachment()
  disposed = true
  ++sparkSequence
  ++threadEpoch
  ++conversationLoadSequence
  ++conversationRequestSequence
  stopPolling()
  clearTimeout(typingClearTimer)
  clearTimeout(avatarClickTimer)
  window.removeEventListener('skatehub:pm-sse', handleSseEvent)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  const targets = scopedElements('.messages-header, .conversation-list, .message-thread, .conversation-item, .thread-header, .message-scroll, .composer, .message-row, .unread-dot')
  if (sendButton.value) targets.push(sendButton.value)
  gsap.killTweensOf(targets)
})
</script>

<style scoped>
.messages-page {
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 0;
}

.messages-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 0 10px;
}

.messages-header .icon-button { width: 44px; height: 44px; }

.messages-header h1,
.list-heading h2,
.thread-header h2 {
  margin: 0;
  color: var(--text);
}

.messages-header h1 {
  font-size: 27px;
  line-height: 1.15;
  letter-spacing: -0.03em;
}

.messages-layout {
  display: grid;
  grid-template-columns: clamp(360px, 30vw, 430px) minmax(0, 1fr);
  height: calc(100vh - 65px);
  min-height: 650px;
  border: 0;
  border-bottom: 1px solid var(--line);
  border-radius: 0;
  overflow: hidden;
  background: var(--surface);
  box-shadow: none;
}

.conversation-list {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-right: 1px solid var(--line);
  background: var(--night-surface, #fbfcfa);
  padding: 28px 24px 20px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.list-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 8px 2px;
}

.list-heading h2 {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0;
}

.list-heading span {
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 700;
}

.unread-dot {
  display: inline-grid;
  place-items: center;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--lg-primary, var(--primary));
  color: var(--lg-on-primary, var(--theme-on-primary, #fff));
  font-size: 11px;
  font-weight: 800;
}

.conversation-tools {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  margin-bottom: 4px;
}

.search-box,
.unread-filter {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--night-surface, #fff);
  color: var(--text-muted);
  transition: border-color .18s ease, box-shadow .18s ease;
}

.search-box {
  padding: 0 12px;
}

.search-box:focus-within {
  border-color: rgba(8, 122, 109, .42);
  box-shadow: 0 0 0 3px rgba(8, 122, 109, .08);
}

.search-box input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  border: 0;
  outline: 0;
  background: transparent;
  font: inherit;
  font-size: 14px;
  box-shadow: none;
}

.unread-filter {
  min-height: 44px;
  padding: 0 12px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}

.unread-filter:has(input:checked) {
  border-color: rgba(8, 122, 109, .32);
  background: rgba(8, 122, 109, .08);
  color: var(--accent);
}

.unread-filter input {
  width: 14px;
  height: 14px;
  margin: 0;
  accent-color: var(--accent);
}

.icon-button {
  display: inline-grid;
  place-items: center;
  width: 40px;
  height: 40px;
  flex: 0 0 auto;
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: var(--night-surface, #fff);
  color: var(--text-soft);
  box-shadow: none;
}

.icon-button::before,
.conversation-item::before,
.retry-link::before {
  display: none;
}

.conversation-entry {
  position: relative;
  width: calc(100% + 48px);
  margin-left: -24px;
}
.messages-page .conversation-entry > .avatar-wrap {
  position: absolute;
  z-index: 1;
  top: 50%;
  left: 24px;
  margin-top: -23px;
}
.conversation-item {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 76px;
  margin: 0;
  padding: 12px 24px 12px 82px;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  background: transparent;
  color: var(--text);
  box-shadow: none;
  text-align: left;
  cursor: pointer;
  transition: background-color .18s ease, color .18s ease;
}

.conversation-entry:last-of-type .conversation-item {
  border-bottom: 1px solid var(--line);
}

.conversation-item:hover,
.conversation-item.active {
  border-color: var(--line);
  background: rgba(8, 122, 109, .07);
  box-shadow: none;
  transform: none;
}

[data-color-mode="dark"] .conversation-item:is(:hover,.active) { background: var(--lg-tone); }
[data-color-mode="dark"] .search-box:focus-within { border-color: var(--lg-accent); box-shadow: 0 0 0 3px #96c4aa22; }
.conversation-item.active::after {
  content: '';
  position: absolute;
  left: 0;
  top: 12px;
  bottom: 12px;
  width: 3px;
  border-radius: 0 4px 4px 0;
  background: var(--accent);
}

.messages-page .avatar-wrap {
  flex: none;
  border: 0;
  padding: 0;
  border-radius: 50%;
  background: none;
  box-shadow: none;
  position: relative;
  display: inline-flex;
}

.avatar-wrap::before { display: none; }
.avatar-wrap i {
  position: absolute;
  right: -1px;
  bottom: 1px;
  width: 10px;
  height: 10px;
  border: 2px solid var(--night-surface, #fbfcfa);
  border-radius: 50%;
  background: var(--accent-warm);
}

.conversation-avatar,
.thread-avatar {
  width: 46px;
  height: 46px;
  border-radius: 50%;
  border: 1px solid var(--line);
  object-fit: cover;
  background: var(--night-surface, #fff);
}

.conversation-copy {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.conversation-topline {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.conversation-topline strong,
.conversation-preview {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conversation-topline strong {
  font-size: 14px;
  font-weight: 800;
}

.conversation-topline small,
.conversation-preview,
.muted,
.thread-header p,
.thread-empty p {
  color: var(--text-muted);
}

.conversation-topline small {
  flex: 0 0 auto;
  font-size: 11px;
}

.conversation-preview {
  font-size: 13px;
}

.list-status {
  padding: 12px 4px;
}

.message-thread {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto auto;
  min-width: 0;
  min-height: 0;
  background: var(--night-surface, #fff);
}

.thread-empty {
  grid-row: 1 / -1;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 8px;
  min-height: 0;
  padding: 24px;
  color: var(--text);
  text-align: center;
  background: var(--lg-soft, var(--surface-muted));
}

.thread-empty-icon {
  display: inline-grid;
  place-items: center;
  width: 54px;
  height: 54px;
  margin-bottom: 4px;
  border-radius: 50%;
  background: rgba(8, 122, 109, .1);
  color: var(--accent);
}

.thread-empty strong {
  font-size: 17px;
}

.thread-empty p {
  margin: 0;
  font-size: 14px;
}

.thread-header {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 12px;
  min-height: 108px;
  padding: 20px 30px;
  border-bottom: 1px solid var(--line);
  background: rgba(var(--night-paper-rgb, 255, 255, 255), .96);
}

.thread-identity {
  min-width: 0;
  flex: 1;
}

.thread-header h2 {
  overflow: hidden;
  font-size: 17px;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.thread-header p {
  margin: 3px 0 0;
  font-size: 12px;
}

.thread-back {
  display: none;
}

.message-scroll {
  position: relative;
  display: grid;
  align-content: start;
  gap: 14px;
  min-height: 0;
  overflow: auto;
  padding: 22px clamp(30px, 5vw, 76px) 30px;
  background: var(--night-surface, #fdfdfb);
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
}

.date-divider {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  margin: 2px 0 8px;
  color: var(--text-muted);
  font-size: 12px;
}

.date-divider::before,
.date-divider::after {
  content: '';
  height: 1px;
  flex: 1;
  background: var(--line);
}

.message-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
}

.message-row.mine {
  flex-direction: row-reverse;
}

.message-avatar {
  width: 34px;
  height: 34px;
  flex: 0 0 auto;
  border: 1px solid var(--line);
  border-radius: 50%;
  object-fit: cover;
  background: var(--night-surface, #fff);
}

.message-stack {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: min(72%, 600px);
}

.message-row.mine .message-stack {
  align-items: flex-end;
}

.message-bubble {
  max-width: 100%;
  padding: 11px 14px;
  border: 0;
  border-radius: 5px 14px 14px 14px;
  background: var(--night-surface-muted, #f1f3f0);
  color: var(--text);
  box-shadow: none;
}

.message-row.mine .message-bubble {
  border-radius: 14px 5px 14px 14px;
  background: var(--accent);
  color: #fff;
}

.message-row.failed .message-bubble {
  outline: 1px solid rgba(185, 28, 28, .28);
  background: var(--night-theme-error-surface, #fff7f5);
  color: var(--text);
}

.message-bubble p {
  white-space: pre-wrap;
  margin: 0;
  font-size: 14px;
  line-height: 1.65;
  word-break: break-word;
}

.message-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  color: var(--text-muted);
  font-size: 11px;
}

.message-meta em {
  color: inherit;
  font-style: normal;
  font-weight: 700;
}

.message-row.failed .message-meta em {
  color: var(--danger);
}

.retry-link {
  min-height: auto;
  margin-top: 3px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--danger);
  box-shadow: none;
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
}

.attachment-menu {
  width: min(380px, 96vw);
  margin: auto auto max(8px, env(safe-area-inset-bottom));
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 18px;
  background: var(--night-surface, white);
  color: var(--text);
}
.attachment-menu::backdrop { background: #0007; }
.attachment-menu div { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.attachment-menu button {
  min-height: 52px;
  border: 0;
  background: var(--night-surface-muted, #f1f3f0);
  color: inherit;
}
.attachment-menu button:last-child { grid-column: 1 / -1; color: var(--accent); background: transparent; }
.chosen-file {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  background: var(--night-surface-muted, #f1f3f0);
  border-radius: 10px;
}
.original-option { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; font-size: 13px; cursor: pointer; }
.original-option input[type="checkbox"] { width: 16px; height: 16px; min-height: 0; margin: 0; }
.chosen-file img { width: 44px; height: 44px; object-fit: contain; border-radius: 6px; }
.chosen-file span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.chosen-file button { margin-left: auto; min-width: 36px; min-height: 36px; font-size: 20px; border: none; background: transparent; cursor: pointer; }
.message-action {
  padding: 0 4px;
  min-height: 24px;
  font-size: 12px;
  color: var(--text-soft);
  background: transparent;
  box-shadow: none;
  border: 0;
}
.message-action:hover { color: var(--accent); background: var(--surface-muted); }
.quote {
  display: block;
  margin: 0 0 6px;
  padding: 5px 9px;
  border-left: 3px solid currentColor;
  border-radius: 3px;
  background: rgb(0 0 0 / 10%);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.pending-quote {
  display: flex;
  align-items: center;
  margin: 0;
  padding: 0 4px 0 9px;
  color: var(--text);
  border-color: var(--accent);
  background: var(--night-surface-muted, #f1f3f0);
}
.pending-quote span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pending-quote button { margin-left: auto; flex: none; width: 36px; height: 36px; padding: 0; font-size: 20px; }
.message-bubble .voice-play {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  justify-content: space-between;
}
.voice-label { position: absolute; clip-path: inset(50%); }
.message-bubble { position: relative; -webkit-touch-callout: none; }
@media (pointer: coarse) {
  .message-bubble { -webkit-user-select: none; user-select: none; }
}
.unheard { position: absolute; top: calc(50% - 4px); right: -13px; width: 8px; height: 8px; background: #f14848; border-radius: 50%; }
.sounding path:nth-child(2) { animation: sound .8s infinite alternate; }
.sounding path:last-child { animation: sound .8s .25s infinite alternate; }
@keyframes sound { from { opacity: .15; } to { opacity: 1; } }
.hold-button {
  touch-action: none;
  -webkit-touch-callout: none;
  -webkit-user-select: none;
  user-select: none;
  min-height: 42px;
  background: var(--night-surface-muted, #f1f3f0);
  color: var(--text);
  border: 1px solid var(--line);
  font-weight: 700;
}
.hold-meter {
  position: absolute;
  bottom: calc(100% + 18px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 6;
  pointer-events: none;
  text-align: center;
  padding: 16px 20px;
  border-radius: 22px;
  background: #086e63;
  color: white;
  white-space: nowrap;
}
.hold-meter.cancelling { background: #bc3434; }
.hold-meter div { display: flex; align-items: center; height: 48px; gap: 4px; justify-content: center; }
.hold-meter i { width: 3px; border-radius: 4px; background: currentColor; }
.voice-controls { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; }
.voice-controls span { margin-right: auto; font-variant-numeric: tabular-nums; }
.voice-controls button { min-height: 40px; padding: 6px 12px; }
.message-bubble .voice-play, .chosen-file .voice-play {
  color: inherit;
  margin: 0;
  padding: 0 4px;
  background: transparent;
  box-shadow: none;
  border: none;
  font-size: 14px;
  min-height: 32px;
}
.composer .icon-button { align-self: center; }
.composer {
  position: relative;
  display: grid;
  grid-template-columns: auto auto auto auto minmax(0, 1fr) auto;
  align-items: end;
  gap: 10px;
  padding: 16px 24px 18px;
  border-top: 1px solid var(--line);
  background: var(--night-surface, #fff);
}

.composer-input {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  min-width: 0;
}

.chosen-image-queue {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.queue-thumb {
  position: relative;
  width: 52px;
  height: 52px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--line);
}

.queue-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.queue-thumb button {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 0;
  background: rgba(15, 23, 42, 0.72);
  color: #fff;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
}

.queue-count-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(15, 118, 110, 0.12);
  color: var(--accent, #0f766e);
}

.annotated-reply-chip {
  border-color: rgba(234, 88, 12, 0.4);
  background: rgba(255, 247, 237, 0.85);
}

.composer textarea {
  min-width: 0;
  min-height: 48px;
  max-height: 132px;
  resize: vertical;
  border: 1px solid var(--line);
  border-radius: 11px;
  padding: 12px 14px;
  font: inherit;
  font-size: 14px;
  line-height: 1.5;
}

.composer-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-muted);
  font-size: 12px;
}

.composer-meta small,
.composer-meta b {
  font-size: inherit;
}

.composer-meta b {
  font-weight: 700;
}

.composer-error {
  margin: 0;
  padding: 9px 30px 0;
  color: var(--danger);
  background: var(--night-surface, #fff);
  font-size: 13px;
  font-weight: 700;
}

.composer .btn-primary,
.load-more,
.load-older,
.new-message-tip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 10px 18px;
  border: 1px solid var(--accent);
  border-radius: 11px;
  cursor: pointer;
  font-weight: 800;
}

.composer .btn-primary,
.new-message-tip {
  background: var(--accent);
  color: #fff;
}

.load-more,
.load-older {
  background: var(--night-surface, #fff);
  color: var(--text-soft);
}

.load-more,
.load-older {
  width: 100%;
  min-height: 36px;
  margin: 10px 0 0;
  border-color: var(--line);
  box-shadow: none;
  font-size: 13px;
}

.load-older {
  justify-self: center;
  width: auto;
  margin: 0 auto 4px;
  padding: 7px 13px;
}

.new-message-tip {
  position: sticky;
  bottom: 8px;
  justify-self: center;
  min-height: 34px;
  padding: 7px 12px;
  box-shadow: 0 10px 24px rgba(8, 122, 109, .2);
}

.btn-primary:disabled,
.load-more:disabled,
.load-older:disabled,
.retry-link:disabled {
  cursor: not-allowed;
  opacity: .55;
}

.empty-tip,
.inline-error {
  border: 1px dashed var(--line-strong);
  border-radius: 11px;
  padding: 14px;
  color: var(--text-muted);
  background: rgba(var(--night-paper-rgb, 255, 255, 255), .7);
  font-size: 13px;
}

.inline-error {
  border-color: rgba(220, 38, 38, .28);
  color: var(--danger);
  background: rgba(var(--night-error-rgb, 254, 242, 242), .78);
}

@media (max-width: 980px) {
  .messages-page {
    padding: 0 0 108px;
  }

  .messages-layout {
    grid-template-columns: minmax(300px, 340px) minmax(0, 1fr);
  }

  .message-scroll {
    padding-inline: 22px;
  }
}

@media (max-width: 760px) {
  .messages-page {
    padding: 12px 10px 108px;
  }

  .messages-layout {
    display: block;
    height: max(250px, calc(100dvh - 164px - env(safe-area-inset-bottom)));
    min-height: 0;
    border-radius: 14px;
  }

  .conversation-list {
    height: 100%;
    border-right: 0;
    padding: 12px 14px;
  }

  .search-box input { font-size: 16px; }

  .conversation-entry {
    width: calc(100% + 28px);
    margin-left: -14px;
  }
  .messages-page .conversation-entry > .avatar-wrap { left: 14px; }
  .conversation-item { padding-inline: 72px 14px; }

  .messages-layout.has-thread .conversation-list {
    display: none;
  }

  .messages-layout:not(.has-thread) .message-thread {
    display: none;
  }

  .thread-back {
    display: inline-grid;
    place-items: center;
  }

  .message-thread {
    height: 100%;
    min-height: 0;
  }

  :global(body:has(.messages-layout.has-thread)) { overflow: hidden; }
  :global(.app-shell:has(.messages-layout.has-thread) > :is(header, nav, footer)) { display: none !important; }
  .messages-page:has(.has-thread) {
    position: fixed;
    inset: var(--chat-top, 0) 0 auto;
    height: var(--chat-height, 100dvh);
    padding: 0;
    overflow: hidden;
  }
  .messages-layout.has-thread {
    height: 100%;
    min-height: 0;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
  .thread-header {
    min-height: 54px;
    gap: 8px;
    padding: calc(6px + env(safe-area-inset-top)) 10px 6px;
  }
  .thread-header p, .composer-meta { display: none; }
  .thread-avatar { width: 34px; height: 34px; }
  .message-scroll {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    padding: 12px;
    overscroll-behavior: contain;
  }
  .message-row { gap: 7px; }
  .message-avatar { width: 30px; height: 30px; }
  .message-stack { max-width: min(82%, calc(100% - 37px)); }
  .message-bubble { padding: 8px 12px; }
  .message-bubble p { font-size: 15px; line-height: 1.5; overflow-wrap: anywhere; }
  .message-meta { margin: 0; gap: 5px; font-size: 11px; }
  .message-meta em { font-weight: 400; }
  .message-action { min-height: 30px; min-width: 36px; font-size: 12px; }
  .composer-input { order: 1; }
  .composer .sticker-toggle, .composer .card-toggle { order: 2; }
  .composer .attach, .composer > .btn-primary { order: 3; }
  .composer {
    grid-template-columns: auto minmax(0, 1fr) auto auto auto;
    gap: 3px;
    padding: 7px 7px calc(7px + env(safe-area-inset-bottom));
  }
  .composer .icon-button {
    align-self: end;
    width: 36px;
    height: 40px;
    padding: 0;
    border: 0;
    box-shadow: none;
    background: transparent;
  }
  .composer textarea {
    resize: none;
    min-height: 40px;
    padding: 7px 9px;
    font-size: 16px;
  }
  .composer .btn-primary {
    min-width: 50px;
    min-height: 40px;
    padding: 6px 9px;
    font-size: 14px;
  }
  .composer-error { padding: 5px 10px 0; }
  .message-thread .voice-play, .message-meta .message-action { background: transparent; }
  .message-thread .voice-play { color: inherit; }
  .composer .btn-primary { color: var(--night-surface, #fff); }
  .chosen-file { gap: 2px; padding: 0; }
  .composer .chosen-file .voice-play { white-space: nowrap; padding: 0; }

  .conversation-tools {
    grid-template-columns: minmax(0, 1fr) auto;
  }
}

@media (max-width: 420px) {
  .unread-filter {
    padding-inline: 10px;
  }

}

.inbox-error p { margin: 0; }
.inbox-error button { min-height: 44px; margin-top: 8px; }
.messages-page .inbox-empty { display: grid; gap: 6px; justify-items: start; background: var(--lg-soft, var(--surface-muted)); border: 0; color: var(--lg-text, var(--text)); }
.inbox-empty p { margin: 0; color: var(--lg-muted, var(--text-muted)); }
.inbox-empty a { display: inline-flex; align-items: center; min-height: 44px; font-weight: 700; color: var(--lg-accent, var(--accent)); }
.inbox-empty button { min-height: 44px; }
.messages-page .message-bubble { border-radius: 16px; line-height: 24px; font-size: 15px; }
.messages-page :is(.composer .btn-primary, .new-message-tip) { background: var(--lg-primary, var(--primary)); color: var(--lg-on-primary, var(--theme-on-primary, #fff)); }
@media (min-width: 981px) {
  .messages-page { max-width: 1272px; width: calc(100% - 48px); margin: 0 auto; padding-block: 0 20px; }
  .messages-layout { grid-template-columns: clamp(300px, 26vw, 328px) minmax(0, 1fr); height: max(540px, calc(100dvh - 130px)); min-height: 0; border: 1px solid var(--lg-border, var(--line)); border-radius: 22px; background: var(--lg-surface, var(--surface)); }
  .conversation-list { padding: 18px 16px; background: var(--lg-surface, var(--surface)); }
  .message-thread { background: var(--lg-surface, var(--surface)); }
}
.conversation-draft { color: var(--lg-accent, var(--accent)); font-weight: 700; }
.thread-history, .thread-spark { min-width: 44px; min-height: 44px; }
.thread-spark { display: inline-flex; justify-content:center; gap: 3px; padding-inline: 6px; font-size: 12px; font-weight: 750; }
.thread-spark .lit { color: var(--lg-accent, var(--accent)); }
.spark-info p { color: var(--lg-muted, var(--text-muted)); line-height: 1.6; margin: 8px 0; }
@media (max-width: 420px) {
  .thread-header { gap: 5px; }
  .thread-header :is(.thread-refresh,.thread-back) { min-width: 44px; min-height: 44px; }
}

/* PM Upgrade styles */
.header-action-group { display: flex; align-items: center; gap: 2px; }
.conversation-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 10px;
  overflow-x: auto;
  scrollbar-width: none;
}
.conversation-tabs::-webkit-scrollbar { display: none; }
.conversation-tabs button {
  flex: none;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
}
.conversation-tabs button.active {
  background: var(--accent, #0f766e);
  border-color: var(--accent, #0f766e);
  color: #fff;
  font-weight: 700;
}
.conversation-entry { position: relative; }
.conversation-entry.pinned { background: color-mix(in srgb, var(--accent, #0f766e) 6%, transparent); border-radius: 12px; }
.pin-flag, .mute-flag { font-size: 11px; margin-right: 3px; }
.group-pill {
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(15, 118, 110, 0.12);
  color: var(--accent, #0f766e);
  margin-left: 4px;
}
.unread-mini-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #ef4444;
  flex: none;
}
.conv-more-btn {
  position: absolute;
  right: 6px;
  top: 6px;
  border: 0;
  background: transparent;
  color: var(--text-muted);
  font-size: 15px;
  padding: 2px 5px;
  border-radius: 6px;
  opacity: 0;
  cursor: pointer;
}
.conversation-entry:hover .conv-more-btn, .conv-more-btn:focus-visible { opacity: 1; }
.conv-popover {
  position: absolute;
  right: 8px;
  top: 32px;
  z-index: 30;
  display: flex;
  flex-direction: column;
  min-width: 118px;
  padding: 4px;
  border-radius: 10px;
  background: var(--night-surface, #fff);
  border: 1px solid var(--line);
  box-shadow: 0 10px 26px rgba(15, 23, 42, 0.16);
}
.conv-popover button {
  border: 0;
  background: transparent;
  color: var(--text);
  text-align: left;
  padding: 7px 10px;
  font-size: 12px;
  border-radius: 7px;
  cursor: pointer;
}
.conv-popover button:hover { background: var(--night-surface-muted, #f1f5f9); }
.sidebar-resizer {
  position: absolute;
  top: 0;
  right: -3px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
}
.conversation-list { position: relative; }

/* 3 Chat Canvas Themes */
.message-thread.theme-street_grid .message-scroll {
  background-image: radial-gradient(rgba(15, 118, 110, 0.12) 1px, transparent 1px);
  background-size: 18px 18px;
}
.message-thread.theme-night_deck .message-scroll {
  background: linear-gradient(180deg, #0f172a 0%, #1e293b 100%);
  color: #f8fafc;
}
.message-thread.drag-active { position: relative; }
.drag-overlay {
  position: absolute;
  inset: 10px;
  z-index: 40;
  display: grid;
  place-items: center;
  border-radius: 16px;
  border: 2px dashed var(--accent, #0f766e);
  background: rgba(15, 118, 110, 0.12);
  font-weight: 700;
  color: var(--accent, #0f766e);
  pointer-events: none;
}
.typing-indicator { color: var(--accent, #0f766e) !important; font-weight: 600; }
.failed-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 14px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 12px;
  border-bottom: 1px solid #fecaca;
}
.failed-banner button {
  border: 0;
  background: #dc2626;
  color: #fff;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 12px;
  cursor: pointer;
}
.unread-divider {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 8px 0;
  color: #ea580c;
  font-size: 12px;
  font-weight: 700;
}
.unread-divider::before, .unread-divider::after { content: ''; flex: 1; height: 1px; background: rgba(234, 88, 12, 0.35); }
.nudge-pill {
  text-align: center;
  margin: 4px 0;
}
.nudge-pill span {
  display: inline-block;
  padding: 3px 12px;
  border-radius: 999px;
  font-size: 12px;
  color: var(--text-muted);
  background: rgba(100, 116, 139, 0.12);
}
.message-row.grouped { margin-top: -6px; }
.avatar-hidden { visibility: hidden; pointer-events: none; }
.nudge-shake { animation: pm-nudge-shake 0.35s ease; }
@keyframes pm-nudge-shake {
  0%, 100% { transform: rotate(0deg); }
  25% { transform: rotate(-12deg); }
  75% { transform: rotate(12deg); }
}
.message-row.highlighted .message-bubble {
  box-shadow: 0 0 0 3px rgba(234, 88, 12, 0.55);
  transition: box-shadow 0.3s ease;
}
.message-row.selected { background: rgba(15, 118, 110, 0.08); border-radius: 12px; }
.multi-check { align-self: center; width: 16px; height: 16px; }
.bubble-clear { background: transparent !important; padding: 0 !important; box-shadow: none !important; }
.inline-emoji { width: 22px; height: 22px; vertical-align: -5px; margin: 0 1px; display: inline-block; }
.msg-link { color: inherit; text-decoration: underline; word-break: break-all; }
.external-quote {
  margin: 4px 0 0;
  padding: 4px 9px;
  border-radius: 8px;
  background: rgba(100, 116, 139, 0.11);
  border-left: 3px solid var(--accent, #0f766e);
  font-size: 12px;
  color: var(--text-muted);
  max-width: 100%;
}
.external-quote.clickable { cursor: pointer; }
.reaction-bar { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 4px; }
.reaction-pill {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--night-surface, #fff);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}
.reaction-pill.mine { border-color: var(--accent, #0f766e); background: rgba(15, 118, 110, 0.12); font-weight: 700; }
.reaction-picker {
  display: inline-flex;
  gap: 2px;
  padding: 4px 6px;
  margin-top: 4px;
  border-radius: 999px;
  background: var(--night-surface, #fff);
  border: 1px solid var(--line);
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.14);
}
.reaction-picker button {
  border: 0;
  background: transparent;
  font-size: 16px;
  padding: 2px 5px;
  cursor: pointer;
  border-radius: 999px;
}
.reaction-picker button:hover { background: rgba(15, 118, 110, 0.12); transform: scale(1.15); }
.icebreaker-box { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 24px 12px; }
.icebreaker-pills { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.icebreaker-pills button {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--night-surface, #fff);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}
.icebreaker-pills button:hover { border-color: var(--accent, #0f766e); color: var(--accent, #0f766e); }
.multi-select-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 14px;
  border-top: 1px solid var(--line);
  background: var(--night-surface-muted, #f8fafc);
  font-size: 12px;
}
.multi-select-bar button {
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--night-surface, #fff);
  color: var(--text);
  cursor: pointer;
}
.multi-select-bar .cancel-multi { margin-left: auto; }
.sticker-suggest-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-top: 1px solid var(--line);
  background: var(--night-surface, #fff);
  overflow-x: auto;
}
.suggest-tag { font-size: 11px; color: var(--text-muted); flex: none; }
.sticker-suggest-bar button {
  width: 44px;
  height: 44px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: transparent;
  cursor: pointer;
  flex: none;
}
.sticker-suggest-bar img { width: 100%; height: 100%; object-fit: contain; }
.site-card-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 12px;
  border-top: 1px solid var(--line);
  background: rgba(15, 118, 110, 0.08);
  font-size: 12px;
}
.site-card-tip button {
  border: 0;
  background: var(--accent, #0f766e);
  color: #fff;
  padding: 4px 10px;
  border-radius: 8px;
  font-size: 12px;
  cursor: pointer;
}
.quick-reply-popup {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px;
  border-top: 1px solid var(--line);
  background: var(--night-surface, #fff);
  max-height: 160px;
  overflow-y: auto;
}
.quick-reply-popup button {
  display: flex;
  gap: 8px;
  align-items: baseline;
  text-align: left;
  padding: 6px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}
.quick-reply-popup button:hover { background: var(--night-surface-muted, #f1f5f9); }
.mini-edit-btn, .send-mode-btn {
  border: 0;
  background: transparent;
  color: var(--accent, #0f766e);
  font-size: 12px;
  cursor: pointer;
  padding: 0 4px;
}
.bubble-context-menu {
  position: fixed;
  z-index: 2000;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  width: min(276px, calc(100vw - 16px));
  max-height: calc(100dvh - 16px);
  box-sizing: border-box;
  padding: 6px;
  border-radius: 13px;
  background: #303133;
  color: #fff;
  box-shadow: 0 4px 16px rgba(0, 0, 0, .16);
}
.bubble-context-menu::before {
  content: '';
  position: absolute;
  left: var(--tip-x);
  top: 0;
  width: 11px;
  height: 11px;
  background: inherit;
  transform: translate(-50%, -50%) rotate(45deg);
}
.bubble-context-menu.above::before { top: 100%; }
@media (max-height: 148px) {
  .bubble-context-menu { overflow-y: auto; }
}
.bubble-context-menu.compact {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  width: min(214px, calc(100vw - 16px));
}
.bubble-context-menu button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 60px;
  padding: 5px 0;
  border: 0;
  border-radius: 8px;
  color: inherit;
  background: transparent;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.2;
  cursor: pointer;
  box-shadow: none;
  transform: none;
}
.bubble-context-menu button::before { display: none; }
.bubble-context-menu button:is(:hover, :focus-visible, :active) { background: #ffffff19; }
.back-latest-tip { background: #0f766e !important; color: #ffffff !important; }
/* WCAG AA contrast hardening for Night Deck theme */
.message-thread.theme-night_deck .message-bubble { color: #f8fafc; }
.message-thread.theme-night_deck .message-row:not(.mine) .message-bubble { background: #334155; color: #f8fafc; }
.message-thread.theme-night_deck .message-meta { color: #cbd5e1; }
.message-thread.theme-night_deck .date-divider span { background: #1e293b; color: #e2e8f0; }

/* Upgraded Spark Modal & Header Celebration */
.thread-spark { border-color: color-mix(in srgb, var(--spark-color, #f97316) 45%, var(--line)); }
.thread-spark .lit { color: var(--spark-color, #f97316); }
.thread-spark.spark-celebrate { animation: spark-pop 0.55s ease; }
@keyframes spark-pop {
  0%, 100% { transform: scale(1); }
  40% { transform: scale(1.22); }
}
@media (prefers-reduced-motion: reduce) {
  .thread-spark.spark-celebrate, .spark-hero-icon.pulse, .nudge-shake { animation: none !important; }
}
.spark-card-upgraded { display: flex; flex-direction: column; gap: 12px; }
.spark-hero {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--spark-color, #f97316) 12%, transparent);
}
.spark-hero-icon { font-size: 32px; line-height: 1; }
.spark-hero-icon.pulse { animation: spark-pop 1.8s ease-in-out infinite; }
.spark-tier-badge {
  display: inline-block;
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--spark-color, #f97316);
  color: #fff;
  margin-bottom: 4px;
}
.spark-hero strong { display: block; font-size: 18px; }
.spark-status-text { margin: 0; font-size: 13px; }
.spark-countdown {
  margin: 0;
  padding: 6px 10px;
  border-radius: 9px;
  background: rgba(234, 88, 12, 0.1);
  color: #c2410c;
  font-size: 12px;
}
.spark-milestone { display: flex; flex-direction: column; gap: 5px; }
.milestone-head { display: flex; justify-content: space-between; font-size: 12px; }
.milestone-bar { height: 8px; border-radius: 999px; background: var(--line, #e2e8f0); overflow: hidden; }
.milestone-bar i { display: block; height: 100%; background: linear-gradient(90deg, #f97316, #eab308); border-radius: 999px; transition: width 0.3s ease; }
.spark-week-strip { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
.spark-day-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 2px;
  border-radius: 10px;
  border: 1px solid var(--line, #e2e8f0);
  font-size: 11px;
  color: var(--text-muted);
}
.spark-day-cell.lit { background: rgba(249, 115, 22, 0.14); border-color: #f97316; color: #c2410c; font-weight: 700; }
.spark-day-cell.partial { background: rgba(234, 179, 8, 0.12); border-color: #eab308; }
.spark-day-cell.today { box-shadow: 0 0 0 2px rgba(15, 118, 110, 0.35); }
.spark-stats-row { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted); }
.spark-ignite-box { display: flex; flex-direction: column; gap: 6px; }
.spark-ignite-btns { display: flex; flex-direction: column; gap: 6px; }
.spark-ignite-btns button {
  text-align: left;
  padding: 7px 11px;
  border-radius: 10px;
  border: 1px solid var(--line, #cbd5e1);
  background: var(--night-surface, #fff);
  color: var(--text);
  font-size: 12px;
  cursor: pointer;
}
.spark-ignite-btns button:hover { border-color: #f97316; color: #c2410c; }
.spark-footnote { font-size: 12px; color: var(--text-muted); margin: 0; }
</style>
