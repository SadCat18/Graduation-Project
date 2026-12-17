import { boardHttp } from './board'
export const studioApi = {
  recommend: body => boardHttp.post('/api/skate/board-studio/recommend', body)
}
