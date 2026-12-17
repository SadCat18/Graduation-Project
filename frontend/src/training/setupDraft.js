import { chinaDate } from './display'

export const newTrainingDraft = () => ({ template: '', goal: '', selfLevel: '', trainingDays: [], sessionMinutes: 20, startDate: chinaDate() })

export function draftPayload(form, templates) {
  const item = templates?.find(value => `${value.id}@${value.version}` === form.template)
  const sessionMinutes = Number(form.sessionMinutes)
  const goal = String(form.goal || '').trim()
  const trainingDays = [...new Set(form.trainingDays)].sort((a,b) => a-b)
  if (!item || !goal || goal.length > 100 || !['BEGINNER', 'FOUNDATION', 'INTERMEDIATE'].includes(form.selfLevel) || !trainingDays.length
    || !Number.isInteger(sessionMinutes) || sessionMinutes < 5 || sessionMinutes > 120 || !form.startDate) return null
  return { templateId: item.id, templateVersion: item.version, goal, selfLevel: form.selfLevel, trainingDays, sessionMinutes, startDate: form.startDate }
}
