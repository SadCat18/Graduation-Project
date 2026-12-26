import { mount, flushPromises } from '@vue/test-utils'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import Activities from './ActivitiesPage.vue'
import Professional from './SkateProfessionalPage.vue'
import Community from './CommunityPage.vue'
import Publish from './PostPublishPage.vue'
import Place from './PlaceDetailPage.vue'
import Profile from './UserProfilePage.vue'
const m=vi.hoisted(()=>({api:Object.fromEntries(['publicActivities','places','skateTricks','videos','skateTrainingPlans','skateTrainingPlanDetail','skateEquipments','equipmentCategories','postCategories','posts','notices','news','placeDetail','placeReviews','publicUserProfile','publicUserPosts'].map(k=>[k,vi.fn()])),regions:vi.fn(),amap:vi.fn(),push:vi.fn()}))
vi.mock('../api',()=>({api:m.api}))
vi.mock('../utils/regions',()=>({cityDirectory:m.regions,regionOptions:m.regions}))
vi.mock('../utils/amap',()=>({loadAMap:m.amap,amapKeyTail:()=>''}))
vi.mock('../utils/requestCache',()=>({getCachedResource:(_key,load)=>load(),loadCachedPublic:(_key,load)=>load()}))
vi.mock('vue-router',async()=>{
 const {reactive}=await import('vue')
 m.route=reactive({params:{id:3},query:{},path:'/skate'})
 const resolve=target=>({fullPath:target.path+'?'+new URLSearchParams(target.query)})
 const replace=async target=>{ Object.assign(m.route,target,resolve(target)) }
 return {useRouter:()=>({resolve,replace,push:(target)=>{m.push(target);if(target?.path==='/skate')m.route.query={...target.query};return Promise.resolve()}}),useRoute:()=>m.route}
})
let w
const mountPage=C=>{w=mount(C,{global:{stubs:{RouterLink:true,AppIcon:true,SkateboardSketch:true,AiLoadingOverlay:true}}});return w}
const button=text=>w.findAll('button').find(b=>b.text()===text)
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
beforeEach(()=>{
 vi.resetAllMocks();Object.assign(m.route,{path:'/skate',params:{id:3},query:{},fullPath:'/skate'});localStorage.clear();sessionStorage.clear();vi.stubGlobal('requestAnimationFrame',fn=>fn())
 for(const k of ['places','skateTricks','videos','notices','news'])m.api[k].mockResolvedValue([])
 m.api.publicActivities.mockResolvedValue({list:[]});m.api.posts.mockResolvedValue({list:[],total:0});m.api.skateEquipments.mockResolvedValue({list:[],total:60})
 m.api.postCategories.mockResolvedValue({filterOptions:[{key:'装备讨论',label:'装备讨论'},{key:'装备分享',label:'装备分享'},{key:'历史第25类',label:'历史第25类'}],createOptions:[{key:'技巧交流',label:'技巧交流'}],aliasMap:{}})
 m.api.equipmentCategories.mockResolvedValue([{key:'工具',label:'工具'},{key:'砂纸',label:'砂纸'}])
 m.api.skateTrainingPlans.mockResolvedValue([{planId:1,planName:'真实形状7天',durationDays:7}]);m.api.skateTrainingPlanDetail.mockResolvedValue({plan:{planId:1,planName:'真实形状7天'},tasks:[1,2,3].map(n=>({taskId:n,dayNo:n,taskTitle:`实际任务${n}`})),scheduleCoverage:{declaredDays:7,availableDays:[1,2,3],missingDays:[4,5,6,7],complete:false}})
 m.api.placeDetail.mockResolvedValue({placeId:3,name:'合成平地',score:4.9,reviewCount:203,localReviewSummary:{score:null,count:0,source:'LOCAL_REVIEWS'},obstacleTags:['rail','unknown-tag'],safetyTips:['Check lighting before night sessions.']});m.api.placeReviews.mockResolvedValue([])
 m.api.publicUserProfile.mockResolvedValue({userId:3,username:'合成用户',followerCount:0,avatar:'https://example.invalid/avatar'});m.api.publicUserPosts.mockResolvedValue({list:[],total:0})
 m.regions.mockResolvedValue(cityRows);m.amap.mockRejectedValue(new Error('SYNTHETIC_MAP_BLOCKED'))
})
afterEach(()=>{w?.unmount();vi.unstubAllGlobals()})
const cityRows=[
 {province:'四川省',city:'成都市',districts:['郫都区','武侯区']},
 {province:'四川省',city:'广元市',districts:['利州区']},
 {province:'湖北省',city:'武汉市',districts:['武昌区']}
]
function mountActivities(query={}){
 Object.assign(m.route,{path:'/activities',query,fullPath:'/activities?'+new URLSearchParams(query)})
 mountPage(Activities)
}
const city=()=>w.get('input[list="activity-cities"]')
const district=()=>w.get('input[list="activity-districts"]')
const districtNames=()=>w.findAll('#activity-districts option').map(option=>option.element.value)
it('F01 SDK denial and region errors are independent; retry restores suggestions without blocking manual entry',async()=>{
 m.regions.mockRejectedValueOnce(new Error('SYNTHETIC_REGION_TIMEOUT'))
 mountActivities();await flushPromises()
 expect(w.text()).toContain('地区列表暂不可用')
 expect(w.findAll('#activity-cities option')).toHaveLength(0)
 expect(city().attributes('disabled')).toBeUndefined()
 await city().setValue('成都市')
 await button('重试地区资料').trigger('click');await flushPromises()
 expect(m.regions).toHaveBeenCalledTimes(2)
 expect(m.api.places).toHaveBeenCalledTimes(1)
 expect(m.api.publicActivities).toHaveBeenCalledTimes(1)
 expect(m.amap).not.toHaveBeenCalled()
 expect(w.text()).not.toContain('地区列表暂不可用')
 expect(districtNames()).toContain('郫都区')
 await button('加载地图').trigger('click');await flushPromises()
 expect(w.text()).toContain('地图暂不可用')
 expect(m.amap).toHaveBeenCalledTimes(1)
 expect(city().element.value).toBe('成都市')
 expect(city().attributes('disabled')).toBeUndefined()
 expect(districtNames()).toContain('武侯区')
 expect(m.regions).toHaveBeenCalledTimes(2)
})
it('F01 a late directory supplies options for the latest city only and children clear immediately',async()=>{
 const late=deferred();m.regions.mockReturnValueOnce(late.promise)
 mountActivities({city:'成都市',district:'武侯区'})
 await flushPromises()
 expect(district().element.value).toBe('武侯区')
 await city().setValue('武汉市')
 expect(district().element.value).toBe('')
 late.resolve(cityRows);await flushPromises()
 expect(city().element.value).toBe('武汉市')
 expect(districtNames()).toEqual(['武昌区'])
 await district().setValue('武昌区')
 await button('清除筛选').trigger('click');await flushPromises()
 expect(city().element.value).toBe('');expect(districtNames()).toEqual([])
 expect(district().element.value).toBe('')
})
it('F01 a superseded region retry cannot replace current options with stale success or failure',async()=>{
 m.regions.mockRejectedValueOnce(new Error('OFFLINE'))
 mountActivities({city:'成都市'});await flushPromises()
 const stale=deferred(),failed=deferred()
 m.regions.mockReturnValueOnce(stale.promise).mockReturnValueOnce(failed.promise)
 const retry=button('重试地区资料')
 await Promise.all([retry.trigger('click'),retry.trigger('click'),retry.trigger('click')])
 await flushPromises()
 expect(m.regions).toHaveBeenCalledTimes(4)
 expect(districtNames()).toContain('武侯区')
 stale.resolve([{province:'四川省',city:'成都市',districts:['过期资料']}])
 failed.reject(new Error('LATE_OLD_ERROR'));await flushPromises()
 expect(w.text()).not.toContain('地区列表暂不可用')
 expect(districtNames()).toEqual(['郫都区','武侯区'])
})
it('F01 changing cities resets district and exact city/district search survives route round-trip',async()=>{
 mountActivities();await flushPromises()
 await city().setValue('成都市')
 await district().setValue('郫都区')
 await city().setValue('广元市')
 expect(district().element.value).toBe('')
 expect(districtNames()).toEqual(['利州区'])
 await city().setValue('成都')
 expect(districtNames()).toContain('郫都区')
 await district().setValue('郫都区')
 await w.get('form.ex-filter').trigger('submit');await flushPromises()
 expect(m.route.query).toEqual({city:'成都市',district:'郫都区'})
 expect(m.api.publicActivities).toHaveBeenLastCalledWith(expect.objectContaining({city:'成都市',district:'郫都区',expired:false}))
 expect(m.api.publicActivities.mock.lastCall[0]).not.toHaveProperty('province')
})
it('F04 activity list survives place failure with retry, then renders unavailable versus real empty summaries',async()=>{
 m.api.places.mockRejectedValueOnce(new Error('SUMMARY_FAILED'))
 mountActivities();await flushPromises()
 expect(w.text()).toContain('场地暂不可用')
 expect(w.text()).not.toContain('暂无可确认的')
 m.api.places.mockResolvedValue([{placeId:1,name:'真实空摘要',score:4.9,reviewCount:203,localReviewSummary:{score:null,count:0,source:'LOCAL_REVIEWS'}},{placeId:2,name:'缺失摘要',score:5,reviewCount:999}])
 await button('重试场地').trigger('click');await flushPromises()
 expect(m.api.places).toHaveBeenCalledTimes(2)
 expect(m.api.publicActivities).toHaveBeenCalledTimes(1)
 expect(w.text()).not.toContain('场地暂不可用')
 expect(w.text()).toContain('暂无本站评分');expect(w.text()).toContain('评分资料暂不可用')
 expect(w.text()).not.toContain('203');expect(w.text()).not.toContain('4.9')
})
it('F03 discloses actual task coverage without offering an unavailable join',async()=>{
 m.api.skateTricks.mockResolvedValue([{trickId:21,trickName:'Foot Brake 脚刹',difficultyLevel:1,category:'平地'}]);m.route.query={tab:'tricks',trickId:'21'};mountPage(Professional);await flushPromises();expect(w.text()).toContain('打卡前请先登录');expect(w.find('.foot-brake-sequence').exists()).toBe(true);await button('训练计划').trigger('click');await flushPromises();expect(w.text()).toContain('3/7 天可看，暂不能加入');expect(w.findAll('.task-row')).toHaveLength(3);expect(w.text()).not.toContain('登录不会补齐');expect(w.findAll('button').some(el=>el.text()==='加入训练计划')).toBe(false)
})
it('F03 complete/unknown/empty coverage and retry remain distinct',async()=>{
 m.api.skateTrainingPlanDetail.mockRejectedValueOnce(new Error('PLAN_FAILED'));mountPage(Professional);await flushPromises();await button('训练计划').trigger('click');await flushPromises();expect(w.text()).toContain('PLAN_FAILED')
 m.api.skateTrainingPlanDetail.mockResolvedValueOnce({plan:{planId:1},tasks:[{taskId:1,dayNo:1},{taskId:2,dayNo:2}],scheduleCoverage:{declaredDays:2,availableDays:[1,2],missingDays:[],complete:true}});await button('重试训练详情').trigger('click');await flushPromises();expect(w.text()).toContain('2 天练习 · 可以开始');expect(w.findAll('.task-row')).toHaveLength(2)
 w.unmount();m.api.skateTrainingPlanDetail.mockResolvedValue({plan:{planId:1},tasks:[]});mountPage(Professional);await flushPromises();await button('训练计划').trigger('click');await flushPromises();expect(w.text()).toContain('暂时无法确认每天的安排');expect(w.text()).not.toContain('2 天练习 · 可以开始')
})
it('F05 community uses full options outside current empty page, exact historical keys and retry',async()=>{
 m.api.postCategories.mockRejectedValueOnce(new Error('CATEGORIES_FAILED'));mountPage(Community);await flushPromises();expect(w.text()).toContain('CATEGORIES_FAILED');await button('重试分类').trigger('click');await flushPromises();await w.get('select[aria-label="帖子分类"]').setValue('历史第25类');await flushPromises();expect(m.api.posts).toHaveBeenLastCalledWith(expect.objectContaining({category:'历史第25类'}));expect(w.text()).toContain('装备讨论');expect(w.text()).toContain('装备分享');await w.get('select[aria-label="帖子分类"]').setValue('');await flushPromises();expect(m.api.posts).toHaveBeenLastCalledWith(expect.objectContaining({category:''}))
})
it('F05 create suggestions share API while free historical input stays possible',async()=>{
 Object.assign(m.route,{path:'/community/publish',params:{}});mountPage(Publish);await flushPromises();expect(w.find('datalist').text()).toContain('技巧交流');expect(w.find('datalist').text()).not.toContain('历史第25类');const category=w.find('input[list]');await category.setValue('历史自由值');expect(category.element.value).toBe('历史自由值')
})
it('F06 full category endpoint supplies tools/grip across pagination and clear uses empty query',async()=>{
 mountPage(Professional);await flushPromises();await button('装备库').trigger('click');await flushPromises();expect(w.find('select[aria-label="装备分类"]').text()).toContain('工具');expect(w.find('select[aria-label="装备分类"]').text()).toContain('砂纸');await w.find('select[aria-label="装备分类"]').setValue('工具');expect(button('筛选装备').attributes('type')).toBe('submit');await w.find('form.filter-bar').trigger('submit');await flushPromises();expect(m.api.skateEquipments).toHaveBeenLastCalledWith({page:1,size:12,category:'工具'});await button('清除筛选').trigger('click');await flushPromises();expect(m.api.skateEquipments).toHaveBeenLastCalledWith({page:1,size:12})
})
it('F06 categories error is independent and retry can yield real empty options',async()=>{
 m.api.equipmentCategories.mockRejectedValueOnce(new Error('EQUIPMENT_CATEGORIES_FAILED'));mountPage(Professional);await flushPromises();await button('装备库').trigger('click');await flushPromises();expect(w.text()).toContain('EQUIPMENT_CATEGORIES_FAILED');m.api.equipmentCategories.mockResolvedValueOnce([]);await button('重试装备分类').trigger('click');await flushPromises();expect(w.text()).not.toContain('EQUIPMENT_CATEGORIES_FAILED');expect(w.find('select[aria-label="装备分类"]').findAll('option')).toHaveLength(1)
})
it('F04 detail shows local empty not legacy numbers; review failure never says zero reviews and is retryable',async()=>{
 m.api.placeReviews.mockRejectedValueOnce(new Error('REVIEWS_FAILED'));mountPage(Place);await flushPromises();expect(w.text()).toContain('暂无本站评分');expect(w.text()).not.toContain('203');expect(w.text()).not.toContain('4.9');expect(w.text()).toContain('评价加载失败');expect(w.text()).not.toContain('尚无评价')
 await button('重试评价').trigger('click');await flushPromises();expect(m.api.placeReviews).toHaveBeenCalledTimes(2);expect(m.api.placeDetail).toHaveBeenCalledTimes(1);expect(w.text()).not.toContain('评价加载失败');expect(w.text()).toContain('尚无评价');expect(w.text()).toContain('栏杆');expect(w.text()).toContain('unknown-tag');expect(w.text()).toContain('夜滑前检查照明条件');expect(w.text()).not.toContain('先收藏场地')
})
it.each([0,1,12])('F07 true fan count %i never uses self-avatar as fans',async count=>{
 m.api.publicUserProfile.mockResolvedValue({userId:3,username:'合成用户',followerCount:count,avatar:'https://example.invalid/avatar'});mountPage(Profile);await flushPromises();const fans=w.get('.follower-stat');expect(fans.findAll('img')).toHaveLength(0);expect(fans.get('strong').text()).toBe(String(count));expect(w.find('[aria-label="在线"]').exists()).toBe(false)
 const image=w.find('.profile-avatar');await image.trigger('error');expect(image.attributes('src')).toBe('/fallback/avatar.svg');await image.trigger('error');expect(image.element.hidden).toBe(true)
})

it('keeps the map viewport on an unchanged 30s tick but removes an expired meeting point', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    vi.setSystemTime(new Date('2026-12-17T10:00:00+08:00'))
    const center = vi.fn(), fit = vi.fn(), destroy = vi.fn()
    m.amap.mockResolvedValueOnce({
      Map: class { setZoomAndCenter = center; setFitView = fit; destroy = destroy },
      Marker: class { on() {} setMap() {} }
    })
    m.api.publicActivities.mockResolvedValueOnce({ list: [{
      activityId: 1, title: '临时集合点', city: '成都市', longitude: 104.05, latitude: 30.6,
      activityStatus: 'SIGNUP_OPEN', activityTime: '2026-12-17T10:00:45'
    }], total: 1 })
    mountActivities({ city: '成都市' })
    await flushPromises()
    await button('加载地图').trigger('click')
    await flushPromises()
    expect(center).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(30000)
    await flushPromises()
    expect(center).toHaveBeenCalledTimes(1)
    expect(fit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(30000)
    await flushPromises()
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(w.text()).toContain('暂无可标注的集合点')
  } finally {
    w.unmount()
    w = null
    vi.useRealTimers()
  }
})
