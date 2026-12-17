<script setup>
import { computed } from 'vue'
const props = defineProps({ title: { type: String, required: true } })
// Keep the source's complete name in the heading. Give a trailing variant its own line.
const parts = computed(() => props.title.match(/^(.+?)(（[^（）]+）)$/u))
</script>
<template>
  <template v-if="parts">{{ parts[1] }}<span class="gear-variant">{{ parts[2] }}</span></template>
  <template v-else>{{ title }}</template>
</template>
