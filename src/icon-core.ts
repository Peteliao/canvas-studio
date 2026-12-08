/* 内置图标库：单色 SVG 数据（纯数据，可在插入后统一换色） */
export interface LibraryIcon {
    id: string;
    name: string;
    keywords: string;
    paths: string;
}

const P = (d: string, evenodd = false): string => `<path d="${d}"${evenodd ? ' fill-rule="evenodd"' : ''}/>`;

export const LIBRARY_ICONS: LibraryIcon[] = [
    { id: 'home', name: '首页', keywords: 'home house 房子', paths: P('M12 3 3 10h2v10h5v-6h4v6h5V10h2z') },
    { id: 'heart', name: '爱心', keywords: 'heart love 喜欢', paths: P('M12 21s-7.5-4.7-9.6-9A5.4 5.4 0 0 1 12 6a5.4 5.4 0 0 1 9.6 6c-2.1 4.3-9.6 9-9.6 9z') },
    { id: 'star', name: '星标', keywords: 'star favorite 收藏', paths: P('M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.3 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z') },
    { id: 'search', name: '搜索', keywords: 'search find 查找', paths: P('M15.5 14h-.8l-.3-.3a6.5 6.5 0 1 0-.7.7l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0A4.5 4.5 0 1 1 9.5 5a4.5 4.5 0 0 1 0 9z') },
    { id: 'user', name: '用户', keywords: 'user person 人 头像', paths: P('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-8 2-8 5v3h16v-3c0-3-4-5-8-5z') },
    { id: 'settings', name: '设置', keywords: 'settings sliders 调节', paths: P('M4 6h9v2H4zM17 4h2v4h-2zM4 11h3v2H4zM11 9h2v4h-2zM4 16h11v2H4zM19 14h2v4h-2z') },
    { id: 'mail', name: '邮件', keywords: 'mail email 信封', paths: P('M2 5h20v14H2V5zm2 2v10h16V7l-8 6-8-6z', true) },
    { id: 'phone', name: '电话', keywords: 'phone call 手机', paths: P('M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.2.4 2.4.6 3.6.6.6 0 1 .4 1 1V20a1 1 0 0 1-1 1C10.6 21 3 13.4 3 4a1 1 0 0 1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.6.1.4 0 .8-.2 1l-2.3 2.2z') },
    { id: 'camera', name: '相机', keywords: 'camera photo 拍照', paths: P('M9 4h6l1.5 2H20a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3.5L9 4zm3 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 2a3 3 0 1 1 0 6 3 3 0 0 1 0-6z', true) },
    { id: 'image', name: '图片', keywords: 'image picture 照片', paths: P('M3 4h18v16H3V4zm2 2v9l4-4 3 3 3-4 4 5V6H5zm2.5 1.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z', true) },
    { id: 'play', name: '播放', keywords: 'play video 视频', paths: P('M8 4l12 8-12 8V4z') },
    { id: 'music', name: '音乐', keywords: 'music note 音符', paths: P('M9 18a3 3 0 1 1-2-2.8V6l12-2v11a3 3 0 1 1-2-2.8V7.2L9 8.9V18z') },
    { id: 'cloud', name: '云朵', keywords: 'cloud 云 存储', paths: P('M6 18a4 4 0 0 1-.5-8A6 6 0 0 1 17 8.5 4.5 4.5 0 0 1 17.5 18H6z') },
    { id: 'lock', name: '锁', keywords: 'lock secure 安全 密码', paths: P('M6 10h12v10H6zM8 10V7a4 4 0 0 1 8 0v3h-2V7a2 2 0 0 0-4 0v3H8z') },
    { id: 'bell', name: '铃铛', keywords: 'bell notification 通知', paths: P('M12 2a6 6 0 0 0-6 6v5l-2 3h16l-2-3V8a6 6 0 0 0-6-6zm-2 16a2 2 0 1 0 4 0h-4z') },
    { id: 'calendar', name: '日历', keywords: 'calendar date 日期', paths: P('M4 5h16v16H4V5zm2 2v2h12V7H6zm0 4v8h12v-8H6z', true) + P('M6 3h2v4H6zM16 3h2v4h-2z') },
    { id: 'folder', name: '文件夹', keywords: 'folder 目录', paths: P('M3 5h7l2 2h9v12H3V5z') },
    { id: 'trash', name: '删除', keywords: 'trash delete 垃圾桶', paths: P('M9 3h6l1 2h4v2H4V5h4l1-2z') + P('M6 8h12l-1 13H7L6 8zm4 2v9h1V10h-1zm3 0v9h1V10h-1z', true) },
    { id: 'download', name: '下载', keywords: 'download 保存', paths: P('M11 3h2v10h3l-4 5-4-5h3V3zM4 19h16v2H4z') },
    { id: 'upload', name: '上传', keywords: 'upload 导出', paths: P('M11 21h2V11h3l-4-5-4 5h3v10zM4 3h16v2H4z') },
    { id: 'check', name: '完成', keywords: 'check done 对勾', paths: P('M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z') },
    { id: 'close', name: '关闭', keywords: 'close x 叉', paths: P('M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z') },
    { id: 'arrow-right', name: '右箭头', keywords: 'arrow right 方向', paths: P('M4 11h12.2l-5.6-5.6L12 4l8 8-8 8-1.4-1.4 5.6-5.6H4z') },
    { id: 'plus', name: '加号', keywords: 'plus add 添加', paths: P('M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z') },
    { id: 'location', name: '定位', keywords: 'location pin 地图', paths: P('M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6z', true) },
    { id: 'clock', name: '时钟', keywords: 'clock time 时间', paths: P('M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-1 5h2v5.6l4 2.4-1 1.7-5-3V7z', true) },
    { id: 'sun', name: '太阳', keywords: 'sun light 晴天', paths: P('M11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4zM4.2 5.6l1.4-1.4 2.8 2.8-1.4 1.4zM15.6 17l1.4-1.4 2.8 2.8-1.4 1.4zM4.2 18.4l2.8-2.8 1.4 1.4-2.8 2.8zM15.6 7l2.8-2.8 1.4 1.4-2.8 2.8z') + P('M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z') },
    { id: 'moon', name: '月亮', keywords: 'moon night 夜晚', paths: P('M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z') },
    { id: 'gift', name: '礼物', keywords: 'gift present 礼品', paths: P('M4 9h16v4H4zM5 14h14v7H5z') + P('M10 4a2.5 2.5 0 0 0-2 4h4V6a2 2 0 0 0-2-2zm4 0a2 2 0 0 0-2 2v2h4a2.5 2.5 0 0 0-2-4z') },
    { id: 'cart', name: '购物车', keywords: 'cart shop 购物 电商', paths: P('M3 3h2l2.6 12.2A2 2 0 0 0 9.6 17H18a2 2 0 0 0 2-1.6L21.6 8H6.2l-.4-2H3V3z') + P('M9 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm9 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z') },
    { id: 'shield', name: '盾牌', keywords: 'shield safe 安全', paths: P('M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3z') },
    { id: 'flag', name: '旗帜', keywords: 'flag 标记 里程碑', paths: P('M5 3h2v18H5zM7 4h11l-2.5 4L18 12H7V4z') },
    { id: 'sparkle', name: '星光', keywords: 'sparkle ✦ star ai 闪烁 智能 装饰', paths: P('M12 2Q13.2 10.8 22 12Q13.2 13.2 12 22Q10.8 13.2 2 12Q10.8 10.8 12 2z') },
    { id: 'edit', name: '编辑', keywords: 'edit pencil 铅笔 修改 书写', paths: P('M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z') },
    { id: 'share', name: '分享', keywords: 'share 转发 共享 发送', paths: P('M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92z') },
    { id: 'link', name: '链接', keywords: 'link chain url 网址 超链接', paths: P('M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z') },
    { id: 'bookmark', name: '书签', keywords: 'bookmark 收藏 标记 夹书', paths: P('M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z') },
    { id: 'tag', name: '标签', keywords: 'tag label 价格 吊牌', paths: P('M21.41 11.58l-9-9C12.05 2.22 11.55 2 11 2H4c-1.1 0-2 .9-2 2v7c0 .55.22 1.05.59 1.42l9 9c.36.36.86.58 1.41.58.55 0 1.05-.22 1.41-.59l7-7c.37-.36.59-.86.59-1.41 0-.55-.23-1.06-.59-1.42zM5.5 7C4.67 7 4 6.33 4 5.5S4.67 4 5.5 4 7 4.67 7 5.5 6.33 7 5.5 7z', true) },
    { id: 'copy', name: '复制', keywords: 'copy duplicate 拷贝 副本', paths: P('M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zM19 5H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2z') },
    { id: 'chart', name: '图表', keywords: 'chart bar graph 数据 统计 柱状图', paths: P('M4 13h4v7H4zm6-9h4v16h-4zm6 5h4v11h-4z') }
];

export function buildIconSvgDataURL(icon: LibraryIcon, color = '#1c2230'): string {
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g fill="${color}">${icon.paths}</g></svg>`;
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
}

export function filterLibraryIcons(query: string): LibraryIcon[] {
    const q = (query || '').trim().toLowerCase();
    if (!q) return LIBRARY_ICONS;
    return LIBRARY_ICONS.filter(i => i.id.includes(q) || i.name.includes(q) || i.keywords.toLowerCase().includes(q));
}
