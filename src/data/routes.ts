import type { CuratedRoute, Region, RouteStop, Season } from '../types/atlas'

function route(
  id: string, title: string, subtitle: string, region: Region, bestSeasons: Season[],
  styleTags: string[], estimatedBudget: [number, number], entries: [number, RouteStop['type'], string, string][],
): CuratedRoute {
  return {
    id, title, subtitle, region, bestSeasons, styleTags, estimatedBudget,
    days: Math.max(...entries.map(([day]) => day)),
    stops: entries.map(([day, type, stopId, note]) => ({ day, type, id: stopId, note })),
  }
}

// Budgets are approximate on-the-ground spending per person in RMB.
export const curatedRoutes = [
  route('beijing-axis', '沿北京中轴走两天', '从宫城楼顶到祭天坛院', '华北', ['春', '秋'], ['古建', '步行'], [310, 560], [
    [1, 'attraction', 'bj-palace', '午门进，留足珍宝馆和中轴的时间。'],
    [1, 'attraction', 'bj-jingshan', '出神武门后过街登万春亭。'],
    [1, 'food', 'bj-duck', '晚餐到前门分半只烤鸭。'],
    [2, 'attraction', 'bj-temple', '东门进，沿丹陛桥向圜丘走。'],
    [2, 'food', 'bj-hotpot', '晚餐用清汤涮手切鲜羊。'],
  ]),
  route('tianjin-river', '海河洋楼与早点', '五大道、意风区和沿河步行', '华北', ['春', '秋'], ['近代建筑', '早点'], [85, 200], [
    [1, 'food', 'tj-pancake', '早餐选绿豆面摊现做。'],
    [1, 'attraction', 'tj-wudadao', '从民园广场出发，走重庆道和睦南道。'],
    [1, 'food', 'tj-bao', '午餐吃一笼鲜肉或三鲜包。'],
    [1, 'attraction', 'tj-italian', '下午过海河，在自由道看红砖建筑。'],
  ]),
  route('suzhou-garden', '园林窗外看苏州', '东北街园林、博物馆和苏式浇头', '华东', ['春', '秋'], ['园林', '博物馆'], [190, 390], [
    [1, 'food', 'js-noodles', '早餐去临顿路先尝碗红汤面。'],
    [1, 'attraction', 'js-szmuseum', '约较早场次，庭院开放时先看水面与白墙。'],
    [1, 'attraction', 'js-suzhou', '下午沿中园与西园水系看廊桥。'],
    [1, 'food', 'js-fish', '晚上多人合点一条鱼并问清重量。'],
  ]),
  route('hangzhou-lake', '从西湖走到茶垄', '湖堤、寺谷和龙井村', '华东', ['春', '秋'], ['湖畔', '茶山'], [180, 460], [
    [1, 'food', 'zj-noodles', '先吃雪菜和笋片的片儿川。'],
    [1, 'attraction', 'zj-westlake', '日出后从湖滨走北山路到白堤。'],
    [1, 'food', 'zj-fish', '午餐在孤山周边选鱼。'],
    [2, 'attraction', 'zj-lingyin', '先看岩壁造像和溪谷。'],
    [2, 'attraction', 'zj-longjing', '下午从龙井村走茶园外围步道。'],
  ]),
  route('guangzhou-lingnan', '在西关喝早茶', '陈家祠的屋脊雕塑和沙面柱廊', '华南', ['春', '秋', '冬'], ['骑楼', '早茶'], [130, 260], [
    [1, 'food', 'gd-dimsum', '荔湾茶楼先点一盅两件。'],
    [1, 'attraction', 'gd-chen', '午前从庭院看陶塑和灰塑。'],
    [1, 'food', 'gd-noodles', '午后到多宝路吃碗竹升云吞面。'],
    [1, 'attraction', 'gd-shamian', '傍晚沿沙面南街缓行至白鹅潭。'],
  ]),
  route('chengdu-basin', '成都竹林与红油', '熊猫基地、市区三国古建和灌县水利', '西南', ['春', '秋'], ['亲子', '川味'], [270, 550], [
    [1, 'attraction', 'sc-panda', '早场进基地，避开午后的熊猫休息时间。'],
    [1, 'food', 'sc-dandan', '回市区吃一碗小份担担面。'],
    [1, 'attraction', 'sc-jinli', '由祠庙中轴走到惠陵红墙。'],
    [1, 'food', 'sc-chuanchuan', '夜里到玉林，按签少量多次取串。'],
    [2, 'attraction', 'sc-dujiangyan', '过安澜索桥，找鱼嘴与内江分向。'],
  ]),
  route('chongqing-crossing', '重庆过江去吃一锅', '老坡街、渡江缆车和嘉陵江夜色', '西南', ['春', '秋'], ['立体山城', '火锅'], [165, 380], [
    [1, 'food', 'cq-noodles', '早上吃二两小面，午前准时到索道站。'],
    [1, 'attraction', 'cq-cable', '过长江后从南岸找返程交通。'],
    [1, 'attraction', 'cq-hongya', '傍晚到嘉滨路看分层灯光。'],
    [1, 'food', 'cq-hotpot', '晚餐按接受程度点锅底。'],
    [2, 'attraction', 'cq-ciqikou', '早些去古码头沿江步行。'],
    [2, 'food', 'cq-mahua', '买散称小袋尝两种口味。'],
  ]),
  route('xian-dynasties', '城墙之内与秦俑坑', '西安城南到临潼，两天看城市时间层次', '西北', ['春', '秋'], ['博物馆', '关中面食'], [280, 550], [
    [1, 'attraction', 'sn-wall', '从永宁门登城，留意瓮城和箭楼。'],
    [1, 'food', 'sn-bun', '在老城试现烤白吉馍和腊汁肉。'],
    [1, 'attraction', 'sn-pagoda', '晚间先看寺院开放再安排广场亮灯。'],
    [2, 'attraction', 'sn-army', '留一整个上午看三坑和丽山园。'],
    [2, 'food', 'sn-paomo', '回老城坐下慢慢掰馍。'],
  ]),
  route('dunhuang-art', '敦煌的壁画和沙色', '上午看洞窟，下午等沙山阴影', '西北', ['春', '秋'], ['石窟', '沙漠'], [365, 740], [
    [1, 'attraction', 'gs-mogao', '先抵数字中心，以预约时段安排交通。'],
    [1, 'food', 'gs-donkey', '午后去沙洲市场吃黄面。'],
    [1, 'attraction', 'gs-crescent', '沿木栈道看月牙泉，再在开放沙坡等日落。'],
  ]),
  route('harbin-snow', '哈尔滨红砖和冰灯', '白昼看穹顶，傍晚看松花江冰雕', '东北', ['冬'], ['冰雪', '城市建筑'], [400, 730], [
    [1, 'attraction', 'hlj-sophia', '早上午从教堂广场走向中央大街。'],
    [1, 'food', 'hlj-lieba', '拿切片尝发酵麦香。'],
    [1, 'food', 'hlj-sausage', '到道里市场选单根切片。'],
    [1, 'attraction', 'hlj-ice', '傍晚前进园，预留日落和亮灯两段拍摄。'],
  ]),
  route('changsha-river', '在湘江两岸找鲜辣', '书院、江洲与马王堆器物', '华中', ['春', '秋'], ['古建', '湘菜'], [180, 420], [
    [1, 'attraction', 'hn-yuelu', '从湖南大学进，书院之后到爱晚亭。'],
    [1, 'attraction', 'hn-orange', '半下午从洲中部向青年雕塑走。'],
    [1, 'food', 'hn-tofu', '回岸趁热试四五块炸豆腐。'],
    [2, 'attraction', 'hn-museum', '至少给马王堆一百分钟。'],
    [2, 'food', 'hn-pepper', '午餐吃一锅剁椒鱼头配清淡时蔬。'],
  ]),
  route('victoria-ridge', '维港、轮渡和卢吉道', '香港滨水和山脊两个视角', '港澳台', ['秋', '冬'], ['城市观景', '步行'], [210, 520], [
    [1, 'food', 'hk-dimsum', '上环吃虾饺后再上山。'],
    [1, 'attraction', 'hk-peak', '从卢吉道看港岛与九龙。'],
    [1, 'attraction', 'hk-victoria', '从中环搭小轮至尖沙咀看灯。'],
    [1, 'food', 'hk-pineapple', '晚些用热奶茶配酥皮酥包。'],
  ]),
  route('macau-lanes', '澳门坡巷与葡式烘焙', '半岛古迹和氹仔旧村纵走', '港澳台', ['秋', '冬'], ['旧街', '糕点'], [120, 330], [
    [1, 'attraction', 'mo-a-ma', '从妈阁前地看山坡寺院。'],
    [1, 'attraction', 'mo-ruins', '沿旧城坡巷走去大三巴，绕侧面看石墙厚度。'],
    [1, 'food', 'mo-jerky', '先选一小包蜜香肉脯。'],
    [2, 'attraction', 'mo-taipa', '沿官也街到龙环葡韵的小湖。'],
    [2, 'food', 'mo-porkbun', '午餐试一只脆面包夹猪扒。'],
    [2, 'food', 'mo-tart', '下午去路环找新出炉的葡式蛋挞。'],
  ]),
]
