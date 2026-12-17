import { boardHttp } from './board'

const root = '/api/admin/gear-updates'
export const gearAdmin = {
  queue: params => boardHttp.get(root, { params }),
  create: data => boardHttp.post(root, data),
  targets: query => boardHttp.get(`${root}/targets`, { params: { query } }),
  detail: (id, productKey) => boardHttp.get(`${root}/${id}`, { params: productKey ? { productKey } : {} }),
  preview: (id, data) => boardHttp.post(`${root}/${id}/preview`, data),
  review: (id, data) => boardHttp.post(`${root}/${id}/review`, data),
  sources: () => boardHttp.get('/api/admin/gear-official/status')
}
