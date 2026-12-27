/* 模板画廊数据：内置成品海报与原生矢量模板，与 public/templates 资源一一对应（纯数据 + 纯计算）
 * 同时接入「轻量原生矢量模板引擎」产出的新类型模板（多比例成品海报 / 社媒 / 横版 / 信息图 / 印刷），
 * 这类模板不依赖 PNG/WebP 二进制，预览由 SVG 实时渲染。 */
import { VECTOR_TEMPLATES } from './template-vector-data';
import type { VectorTemplate } from './template-core';

/** 模板分组（对应工作台分类筛选）；poster = 9:16 成品海报，poster-plus = 其他比例的原生矢量成品海报 */
export type TemplateGroup = 'poster' | 'poster-plus' | 'social' | 'landscape' | 'infographic' | 'print';

export interface TemplateSwatchOption {
    id: string;
    name: string;
    colors: string[];
    /** 相对 public/templates 的原图路径 */
    file: string;
    /** 相对 public/templates 的缩略图路径 */
    thumb: string;
    w: number;
    h: number;
    /** 相对 public/templates/src 的 HTML 渲染 URL（含 ?demo=&palette=）；为空则不可拆分为元素 */
    src: string | null;
}

export interface TemplateProductOption {
    name: string;
    swatches: TemplateSwatchOption[];
}

export interface GalleryTemplate {
    id: string;
    no: string;
    name: string;
    en: string;
    desc: string;
    tags: string[];
    group: TemplateGroup;
    w: number;
    h: number;
    products: TemplateProductOption[];
    /** 原生矢量模板数据（存在时由模板引擎实时渲染 SVG 预览并直接展开为画布图元） */
    native?: VectorTemplate;
}

export type ScaleMode = 'percent' | 'width' | 'height' | 'fitCanvas' | 'fillCanvas';
export type ImportPlacement = 'center' | 'topLeft' | 'viewport';

export interface ImportSize {
    w: number;
    h: number;
    scale: number;
}

export const TEMPLATE_BASE = './templates/';
export const TEMPLATE_SRC_BASE = './templates/src/';

/** 模板库目录：21 款精制海报版式（含产品 × 配色组合） */
const POSTER_GALLERY: GalleryTemplate[] = [
  {
    "id": "00-editorial-panel",
    "no": "00",
    "name": "上图上文 · 信息面板",
    "en": "",
    "desc": "主图占上方约四分之三，底部纸感面板承载卖点；左侧编号列表 + 右侧二维码竖栏，信息完整、稳妥耐看，适合作为常规投放主版。",
    "tags": [
      "稳重",
      "信息完整",
      "纸感"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "默认产品",
        "swatches": [
          {
            "id": "base",
            "name": "奶油荧光（默认）",
            "colors": [
              "#F4EFE5",
              "#C9DC4E",
              "#1E1B18"
            ],
            "file": "poster/00-editorial-panel.webp",
            "thumb": "_thumbs/poster__00-editorial-panel.webp",
            "w": 1080,
            "h": 1920,
            "src": "index.html"
          },
          {
            "id": "champagne",
            "name": "香槟米金",
            "colors": [
              "#F3EDE1",
              "#C9A45C",
              "#1F1B15"
            ],
            "file": "poster/palettes/00-editorial-panel-champagne.webp",
            "thumb": "_thumbs/poster__palettes__00-editorial-panel-champagne.webp",
            "w": 1080,
            "h": 1920,
            "src": "index.html?palette=champagne"
          },
          {
            "id": "sage",
            "name": "鼠尾草绿",
            "colors": [
              "#ECEFE6",
              "#2F5D4A",
              "#17231B"
            ],
            "file": "poster/palettes/00-editorial-panel-sage.webp",
            "thumb": "_thumbs/poster__palettes__00-editorial-panel-sage.webp",
            "w": 1080,
            "h": 1920,
            "src": "index.html?palette=sage"
          },
          {
            "id": "midnight",
            "name": "午夜墨金",
            "colors": [
              "#14130F",
              "#C9A45C",
              "#F2EBDC"
            ],
            "file": "poster/palettes/00-editorial-panel-midnight.webp",
            "thumb": "_thumbs/poster__palettes__00-editorial-panel-midnight.webp",
            "w": 1080,
            "h": 1920,
            "src": "index.html?palette=midnight"
          },
          {
            "id": "cobalt",
            "name": "钴蓝纸白",
            "colors": [
              "#EDF0F7",
              "#2B4FD6",
              "#111B33"
            ],
            "file": "poster/palettes/00-editorial-panel-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__00-editorial-panel-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "index.html?palette=cobalt"
          },
          {
            "id": "terracotta",
            "name": "赤陶暖砂",
            "colors": [
              "#F5ECE3",
              "#C25A3A",
              "#2C1B15"
            ],
            "file": "poster/palettes/00-editorial-panel-terracotta.webp",
            "thumb": "_thumbs/poster__palettes__00-editorial-panel-terracotta.webp",
            "w": 1080,
            "h": 1920,
            "src": "index.html?palette=terracotta"
          }
        ]
      }
    ]
  },
  {
    "id": "01-cover",
    "no": "01",
    "name": "杂志封面",
    "en": "Full-bleed Cover",
    "desc": "主图整幅出血，衬线大标题压在画面下方，荧光绿点亮“皮肤里”；二维码像“本期推荐”悬浮在右侧暗部，底部三栏导读收尾，气场最足。",
    "tags": [
      "大气",
      "视觉冲击",
      "全出血"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "默认产品",
        "swatches": [
          {
            "id": "base",
            "name": "暗夜荧光（默认）",
            "colors": [
              "#12110E",
              "#C9DC4E",
              "#FFFDF8"
            ],
            "file": "poster/01-cover.webp",
            "thumb": "_thumbs/poster__01-cover.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/01-cover.html"
          },
          {
            "id": "gold",
            "name": "黑金夜色",
            "colors": [
              "#100E0B",
              "#E3B873",
              "#F6EFE3"
            ],
            "file": "poster/palettes/01-cover-gold.webp",
            "thumb": "_thumbs/poster__palettes__01-cover-gold.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/01-cover.html?palette=gold"
          },
          {
            "id": "wine",
            "name": "酒红夜色",
            "colors": [
              "#190A0D",
              "#E8A798",
              "#F7EDE2"
            ],
            "file": "poster/palettes/01-cover-wine.webp",
            "thumb": "_thumbs/poster__palettes__01-cover-wine.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/01-cover.html?palette=wine"
          },
          {
            "id": "navy",
            "name": "午夜蓝调",
            "colors": [
              "#0A1020",
              "#A9C1E8",
              "#F0F2F6"
            ],
            "file": "poster/palettes/01-cover-navy.webp",
            "thumb": "_thumbs/poster__palettes__01-cover-navy.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/01-cover.html?palette=navy"
          },
          {
            "id": "forest",
            "name": "墨绿夜色",
            "colors": [
              "#091812",
              "#B6E3A8",
              "#F0F5EC"
            ],
            "file": "poster/palettes/01-cover-forest.webp",
            "thumb": "_thumbs/poster__palettes__01-cover-forest.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/01-cover.html?palette=forest"
          },
          {
            "id": "plum",
            "name": "紫霞夜色",
            "colors": [
              "#180C1C",
              "#E7B8DB",
              "#F8EEF6"
            ],
            "file": "poster/palettes/01-cover-plum.webp",
            "thumb": "_thumbs/poster__palettes__01-cover-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/01-cover.html?palette=plum"
          }
        ]
      }
    ]
  },
  {
    "id": "02-split",
    "no": "02",
    "name": "左右分栏",
    "en": "Split Rail",
    "desc": "左侧 400px 纸感竖栏承载全部文字，右侧主图贯通到底；标题三行错落有节奏，卖点用细线分隔，栏目感强，适合多款连排成系列。",
    "tags": [
      "编辑感",
      "系列化",
      "竖栏"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "默认产品",
        "swatches": [
          {
            "id": "base",
            "name": "奶油荧光（默认）",
            "colors": [
              "#F4EFE5",
              "#C9DC4E",
              "#1E1B18"
            ],
            "file": "poster/02-split.webp",
            "thumb": "_thumbs/poster__02-split.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/02-split.html"
          },
          {
            "id": "champagne",
            "name": "香槟米金",
            "colors": [
              "#F3EDE1",
              "#C9A45C",
              "#1F1B15"
            ],
            "file": "poster/palettes/02-split-champagne.webp",
            "thumb": "_thumbs/poster__palettes__02-split-champagne.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/02-split.html?palette=champagne"
          },
          {
            "id": "sage",
            "name": "鼠尾草绿",
            "colors": [
              "#ECEFE6",
              "#2F5D4A",
              "#17231B"
            ],
            "file": "poster/palettes/02-split-sage.webp",
            "thumb": "_thumbs/poster__palettes__02-split-sage.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/02-split.html?palette=sage"
          },
          {
            "id": "blush",
            "name": "干玫瑰",
            "colors": [
              "#F5E9E4",
              "#B4685C",
              "#2A1B18"
            ],
            "file": "poster/palettes/02-split-blush.webp",
            "thumb": "_thumbs/poster__palettes__02-split-blush.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/02-split.html?palette=blush"
          },
          {
            "id": "cobalt",
            "name": "钴蓝纸白",
            "colors": [
              "#EDF1F8",
              "#2B4FD6",
              "#101B33"
            ],
            "file": "poster/palettes/02-split-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__02-split-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/02-split.html?palette=cobalt"
          },
          {
            "id": "slate",
            "name": "石板灰蓝",
            "colors": [
              "#ECEFF1",
              "#4A667A",
              "#1A2229"
            ],
            "file": "poster/palettes/02-split-slate.webp",
            "thumb": "_thumbs/poster__palettes__02-split-slate.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/02-split.html?palette=slate"
          }
        ]
      }
    ]
  },
  {
    "id": "03-grid",
    "no": "03",
    "name": "色块网格",
    "en": "Swiss Block Grid",
    "desc": "圆角主图 + 荧光绿标题色块叠压 + 圆形 LOOK 贴纸；下半部三栏网格，底部深色“票根条”收口，年轻、利落，最像新消费品牌的种草图。",
    "tags": [
      "年轻",
      "色块",
      "强识别"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "默认产品",
        "swatches": [
          {
            "id": "base",
            "name": "荧光青柠（默认）",
            "colors": [
              "#F4EFE5",
              "#C9DC4E",
              "#1E1B18"
            ],
            "file": "poster/03-grid.webp",
            "thumb": "_thumbs/poster__03-grid.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/03-grid.html"
          },
          {
            "id": "sky",
            "name": "晴空蓝",
            "colors": [
              "#EDF2F8",
              "#8FB8F5",
              "#0E1B33"
            ],
            "file": "poster/palettes/03-grid-sky.webp",
            "thumb": "_thumbs/poster__palettes__03-grid-sky.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/03-grid.html?palette=sky"
          },
          {
            "id": "coral",
            "name": "珊瑚橘",
            "colors": [
              "#FBF0EA",
              "#FF8A65",
              "#24110B"
            ],
            "file": "poster/palettes/03-grid-coral.webp",
            "thumb": "_thumbs/poster__palettes__03-grid-coral.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/03-grid.html?palette=coral"
          },
          {
            "id": "butter",
            "name": "奶油黄",
            "colors": [
              "#FBF6E3",
              "#F4D35E",
              "#1F1A0A"
            ],
            "file": "poster/palettes/03-grid-butter.webp",
            "thumb": "_thumbs/poster__palettes__03-grid-butter.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/03-grid.html?palette=butter"
          },
          {
            "id": "mint",
            "name": "薄荷青",
            "colors": [
              "#E9F5F0",
              "#3DBF9A",
              "#0E2B24"
            ],
            "file": "poster/palettes/03-grid-mint.webp",
            "thumb": "_thumbs/poster__palettes__03-grid-mint.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/03-grid.html?palette=mint"
          },
          {
            "id": "lavender",
            "name": "丁香紫",
            "colors": [
              "#F2EEF8",
              "#9B7BE0",
              "#221736"
            ],
            "file": "poster/palettes/03-grid-lavender.webp",
            "thumb": "_thumbs/poster__palettes__03-grid-lavender.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/03-grid.html?palette=lavender"
          }
        ]
      }
    ]
  },
  {
    "id": "04-arch",
    "no": "04",
    "name": "拱窗画廊",
    "en": "Gallery Arch",
    "desc": "居中对称构图，拱形画框配双线描边，两侧竖排展签像美术馆标签；标题与说明居中，底部三栏极简卖点，克制、高级，适合品牌形象款。",
    "tags": [
      "高级",
      "留白",
      "对称"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "默认产品",
        "swatches": [
          {
            "id": "base",
            "name": "奶油荧光（默认）",
            "colors": [
              "#F4EFE5",
              "#C9DC4E",
              "#1E1B18"
            ],
            "file": "poster/04-arch.webp",
            "thumb": "_thumbs/poster__04-arch.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/04-arch.html"
          },
          {
            "id": "champagne",
            "name": "香槟米金",
            "colors": [
              "#F3EDE1",
              "#C9A45C",
              "#1F1B15"
            ],
            "file": "poster/palettes/04-arch-champagne.webp",
            "thumb": "_thumbs/poster__palettes__04-arch-champagne.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/04-arch.html?palette=champagne"
          },
          {
            "id": "sage",
            "name": "鼠尾草绿",
            "colors": [
              "#ECEFE6",
              "#2F5D4A",
              "#17231B"
            ],
            "file": "poster/palettes/04-arch-sage.webp",
            "thumb": "_thumbs/poster__palettes__04-arch-sage.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/04-arch.html?palette=sage"
          },
          {
            "id": "blush",
            "name": "干玫瑰",
            "colors": [
              "#F5E9E4",
              "#B4685C",
              "#2A1B18"
            ],
            "file": "poster/palettes/04-arch-blush.webp",
            "thumb": "_thumbs/poster__palettes__04-arch-blush.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/04-arch.html?palette=blush"
          },
          {
            "id": "cobalt",
            "name": "钴蓝纸白",
            "colors": [
              "#EDF1F8",
              "#2B4FD6",
              "#101B33"
            ],
            "file": "poster/palettes/04-arch-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__04-arch-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/04-arch.html?palette=cobalt"
          },
          {
            "id": "butter",
            "name": "奶油黄",
            "colors": [
              "#FBF6E3",
              "#E2B93C",
              "#1F1A0A"
            ],
            "file": "poster/palettes/04-arch-butter.webp",
            "thumb": "_thumbs/poster__palettes__04-arch-butter.webp",
            "w": 1080,
            "h": 1920,
            "src": "layouts/04-arch.html?palette=butter"
          }
        ]
      }
    ]
  },
  {
    "id": "06-atelier",
    "no": "06",
    "name": "高定画册",
    "en": "Atelier",
    "desc": "双细线画框围合版面，竖排品名 + 要点清单立在左侧，错位色块衬在主图背后；大量留白配衬线大字，像高定画册内页，二维码居中收尾，安静而贵气。",
    "tags": [
      "留白",
      "画册感",
      "竖排品名",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "奶油黄铜（默认）",
            "colors": [
              "#F1EBDD",
              "#C9A45C",
              "#1F1B15"
            ],
            "file": "poster/06-atelier.webp",
            "thumb": "_thumbs/poster__06-atelier.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html"
          },
          {
            "id": "forest",
            "name": "松墨金",
            "colors": [
              "#E9EFE6",
              "#1F4D3B",
              "#14241C"
            ],
            "file": "poster/palettes/06-atelier-forest.webp",
            "thumb": "_thumbs/poster__palettes__06-atelier-forest.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?palette=forest"
          },
          {
            "id": "rose",
            "name": "干玫瑰",
            "colors": [
              "#F5E9E4",
              "#B4685C",
              "#2A1B18"
            ],
            "file": "poster/palettes/06-atelier-rose.webp",
            "thumb": "_thumbs/poster__palettes__06-atelier-rose.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?palette=rose"
          },
          {
            "id": "midnight",
            "name": "午夜墨金",
            "colors": [
              "#14130F",
              "#C9A45C",
              "#F2EBDC"
            ],
            "file": "poster/palettes/06-atelier-midnight.webp",
            "thumb": "_thumbs/poster__palettes__06-atelier-midnight.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?palette=midnight"
          },
          {
            "id": "cobalt",
            "name": "靛蓝纸白",
            "colors": [
              "#EDF1F8",
              "#2B4FD6",
              "#101B33"
            ],
            "file": "poster/palettes/06-atelier-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__06-atelier-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?palette=cobalt"
          },
          {
            "id": "amber",
            "name": "奶油琥珀",
            "colors": [
              "#FBF5E3",
              "#C89B2C",
              "#241B0A"
            ],
            "file": "poster/palettes/06-atelier-amber.webp",
            "thumb": "_thumbs/poster__palettes__06-atelier-amber.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?palette=amber"
          }
        ]
      },
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "奶油黄铜（默认）",
            "colors": [
              "#F1EBDD",
              "#C9A45C",
              "#1F1B15"
            ],
            "file": "poster/demo-06-candle.webp",
            "thumb": "_thumbs/poster__demo-06-candle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?demo=candle"
          },
          {
            "id": "forest",
            "name": "松墨金",
            "colors": [
              "#E9EFE6",
              "#1F4D3B",
              "#14241C"
            ],
            "file": "poster/palettes/demo-06-candle-forest.webp",
            "thumb": "_thumbs/poster__palettes__demo-06-candle-forest.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?demo=candle&palette=forest"
          },
          {
            "id": "rose",
            "name": "干玫瑰",
            "colors": [
              "#F5E9E4",
              "#B4685C",
              "#2A1B18"
            ],
            "file": "poster/palettes/demo-06-candle-rose.webp",
            "thumb": "_thumbs/poster__palettes__demo-06-candle-rose.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?demo=candle&palette=rose"
          },
          {
            "id": "midnight",
            "name": "午夜墨金",
            "colors": [
              "#14130F",
              "#C9A45C",
              "#F2EBDC"
            ],
            "file": "poster/palettes/demo-06-candle-midnight.webp",
            "thumb": "_thumbs/poster__palettes__demo-06-candle-midnight.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?demo=candle&palette=midnight"
          },
          {
            "id": "cobalt",
            "name": "靛蓝纸白",
            "colors": [
              "#EDF1F8",
              "#2B4FD6",
              "#101B33"
            ],
            "file": "poster/palettes/demo-06-candle-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__demo-06-candle-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?demo=candle&palette=cobalt"
          },
          {
            "id": "amber",
            "name": "奶油琥珀",
            "colors": [
              "#FBF5E3",
              "#C89B2C",
              "#241B0A"
            ],
            "file": "poster/palettes/demo-06-candle-amber.webp",
            "thumb": "_thumbs/poster__palettes__demo-06-candle-amber.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/06-atelier.html?demo=candle&palette=amber"
          }
        ]
      }
    ]
  },
  {
    "id": "07-monument",
    "no": "07",
    "name": "跨版巨幅",
    "en": "Monument",
    "desc": "上半幅深色大色块托起巨幅标题与 N° 编号，主图从深色区跨进纸色区，打破分界；左右窄栏分别放竖排品牌字与二维码，三栏卖点压底，气场最足、最适合做主视觉。",
    "tags": [
      "大字",
      "跨色块",
      "有气势"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "墨黑荧光（默认）",
            "colors": [
              "#171612",
              "#C9DC4E",
              "#F2EDE2"
            ],
            "file": "poster/07-monument.webp",
            "thumb": "_thumbs/poster__07-monument.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html"
          },
          {
            "id": "cobalt",
            "name": "钴蓝明黄",
            "colors": [
              "#13296E",
              "#F2C94C",
              "#F2EDE2"
            ],
            "file": "poster/palettes/07-monument-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__07-monument-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?palette=cobalt"
          },
          {
            "id": "wine",
            "name": "酒红香槟",
            "colors": [
              "#3B0F1A",
              "#E3B873",
              "#F2EDE2"
            ],
            "file": "poster/palettes/07-monument-wine.webp",
            "thumb": "_thumbs/poster__palettes__07-monument-wine.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?palette=wine"
          },
          {
            "id": "pine",
            "name": "松绿金",
            "colors": [
              "#123128",
              "#D8B77A",
              "#F2EDE2"
            ],
            "file": "poster/palettes/07-monument-pine.webp",
            "thumb": "_thumbs/poster__palettes__07-monument-pine.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?palette=pine"
          },
          {
            "id": "plum",
            "name": "深紫香槟",
            "colors": [
              "#3A1338",
              "#E3B873",
              "#F7EDF5"
            ],
            "file": "poster/palettes/07-monument-plum.webp",
            "thumb": "_thumbs/poster__palettes__07-monument-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?palette=plum"
          },
          {
            "id": "terracotta",
            "name": "赤陶奶油",
            "colors": [
              "#8C3521",
              "#EAC489",
              "#FAF0E8"
            ],
            "file": "poster/palettes/07-monument-terracotta.webp",
            "thumb": "_thumbs/poster__palettes__07-monument-terracotta.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?palette=terracotta"
          }
        ]
      },
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "墨黑荧光（默认）",
            "colors": [
              "#171612",
              "#C9DC4E",
              "#F2EDE2"
            ],
            "file": "poster/demo-07-bottle.webp",
            "thumb": "_thumbs/poster__demo-07-bottle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?demo=bottle"
          },
          {
            "id": "cobalt",
            "name": "钴蓝明黄",
            "colors": [
              "#13296E",
              "#F2C94C",
              "#F2EDE2"
            ],
            "file": "poster/palettes/demo-07-bottle-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__demo-07-bottle-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?demo=bottle&palette=cobalt"
          },
          {
            "id": "wine",
            "name": "酒红香槟",
            "colors": [
              "#3B0F1A",
              "#E3B873",
              "#F2EDE2"
            ],
            "file": "poster/palettes/demo-07-bottle-wine.webp",
            "thumb": "_thumbs/poster__palettes__demo-07-bottle-wine.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?demo=bottle&palette=wine"
          },
          {
            "id": "pine",
            "name": "松绿金",
            "colors": [
              "#123128",
              "#D8B77A",
              "#F2EDE2"
            ],
            "file": "poster/palettes/demo-07-bottle-pine.webp",
            "thumb": "_thumbs/poster__palettes__demo-07-bottle-pine.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?demo=bottle&palette=pine"
          },
          {
            "id": "plum",
            "name": "深紫香槟",
            "colors": [
              "#3A1338",
              "#E3B873",
              "#F7EDF5"
            ],
            "file": "poster/palettes/demo-07-bottle-plum.webp",
            "thumb": "_thumbs/poster__palettes__demo-07-bottle-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?demo=bottle&palette=plum"
          },
          {
            "id": "terracotta",
            "name": "赤陶奶油",
            "colors": [
              "#8C3521",
              "#EAC489",
              "#FAF0E8"
            ],
            "file": "poster/palettes/demo-07-bottle-terracotta.webp",
            "thumb": "_thumbs/poster__palettes__demo-07-bottle-terracotta.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/07-monument.html?demo=bottle&palette=terracotta"
          }
        ]
      }
    ]
  },
  {
    "id": "08-maison",
    "no": "08",
    "name": "墨绿殿堂",
    "en": "Maison",
    "desc": "墨绿底配香槟金，居中对称、双线金框、菱形饰点；主图嵌在留白衬边的细框里，两侧竖排小字像展签，卖点以细金线分栏，礼盒般的高级质感，适合高客单产品。",
    "tags": [
      "墨绿金",
      "对称",
      "高客单",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "墨绿香槟（默认）",
            "colors": [
              "#12231D",
              "#D6B77E",
              "#F3EDE0"
            ],
            "file": "poster/08-maison.webp",
            "thumb": "_thumbs/poster__08-maison.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html"
          },
          {
            "id": "burgundy",
            "name": "酒红香槟",
            "colors": [
              "#2A0E16",
              "#D9B77E",
              "#F5EBDD"
            ],
            "file": "poster/palettes/08-maison-burgundy.webp",
            "thumb": "_thumbs/poster__palettes__08-maison-burgundy.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?palette=burgundy"
          },
          {
            "id": "navy",
            "name": "午夜蓝金",
            "colors": [
              "#0E1A2C",
              "#D4B483",
              "#F1EEE4"
            ],
            "file": "poster/palettes/08-maison-navy.webp",
            "thumb": "_thumbs/poster__palettes__08-maison-navy.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?palette=navy"
          },
          {
            "id": "ivory",
            "name": "象牙金",
            "colors": [
              "#F3EDE1",
              "#A67C3D",
              "#1E2A24"
            ],
            "file": "poster/palettes/08-maison-ivory.webp",
            "thumb": "_thumbs/poster__palettes__08-maison-ivory.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?palette=ivory"
          },
          {
            "id": "plum",
            "name": "深紫鎏金",
            "colors": [
              "#1E0F22",
              "#D9B77E",
              "#F5EBF3"
            ],
            "file": "poster/palettes/08-maison-plum.webp",
            "thumb": "_thumbs/poster__palettes__08-maison-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?palette=plum"
          },
          {
            "id": "bronze",
            "name": "古铜咖",
            "colors": [
              "#1C140D",
              "#D4A468",
              "#F5EBDE"
            ],
            "file": "poster/palettes/08-maison-bronze.webp",
            "thumb": "_thumbs/poster__palettes__08-maison-bronze.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?palette=bronze"
          }
        ]
      },
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "墨绿香槟（默认）",
            "colors": [
              "#12231D",
              "#D6B77E",
              "#F3EDE0"
            ],
            "file": "poster/demo-08-serum.webp",
            "thumb": "_thumbs/poster__demo-08-serum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?demo=serum"
          },
          {
            "id": "burgundy",
            "name": "酒红香槟",
            "colors": [
              "#2A0E16",
              "#D9B77E",
              "#F5EBDD"
            ],
            "file": "poster/palettes/demo-08-serum-burgundy.webp",
            "thumb": "_thumbs/poster__palettes__demo-08-serum-burgundy.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?demo=serum&palette=burgundy"
          },
          {
            "id": "navy",
            "name": "午夜蓝金",
            "colors": [
              "#0E1A2C",
              "#D4B483",
              "#F1EEE4"
            ],
            "file": "poster/palettes/demo-08-serum-navy.webp",
            "thumb": "_thumbs/poster__palettes__demo-08-serum-navy.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?demo=serum&palette=navy"
          },
          {
            "id": "ivory",
            "name": "象牙金",
            "colors": [
              "#F3EDE1",
              "#A67C3D",
              "#1E2A24"
            ],
            "file": "poster/palettes/demo-08-serum-ivory.webp",
            "thumb": "_thumbs/poster__palettes__demo-08-serum-ivory.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?demo=serum&palette=ivory"
          },
          {
            "id": "plum",
            "name": "深紫鎏金",
            "colors": [
              "#1E0F22",
              "#D9B77E",
              "#F5EBF3"
            ],
            "file": "poster/palettes/demo-08-serum-plum.webp",
            "thumb": "_thumbs/poster__palettes__demo-08-serum-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?demo=serum&palette=plum"
          },
          {
            "id": "bronze",
            "name": "古铜咖",
            "colors": [
              "#1C140D",
              "#D4A468",
              "#F5EBDE"
            ],
            "file": "poster/palettes/demo-08-serum-bronze.webp",
            "thumb": "_thumbs/poster__palettes__demo-08-serum-bronze.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/08-maison.html?demo=serum&palette=bronze"
          }
        ]
      }
    ]
  },
  {
    "id": "09-orient",
    "no": "09",
    "name": "东方竖排",
    "en": "Orient",
    "desc": "竖排衬线大字立在右侧，朱砂印章与竖排品名点题；左侧窄长主图配错位细线框，底部横排说明与二维码收口。东方留白的气韵，适合茶、香氛、文创与护肤。",
    "tags": [
      "竖排",
      "朱砂印章",
      "东方留白",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "朱砂宣纸（默认）",
            "colors": [
              "#F2ECDF",
              "#B4462C",
              "#1F1B15"
            ],
            "file": "poster/09-orient.webp",
            "thumb": "_thumbs/poster__09-orient.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html"
          },
          {
            "id": "indigo",
            "name": "靛青宣纸",
            "colors": [
              "#EDF1F4",
              "#2C4E7A",
              "#14202C"
            ],
            "file": "poster/palettes/09-orient-indigo.webp",
            "thumb": "_thumbs/poster__palettes__09-orient-indigo.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?palette=indigo"
          },
          {
            "id": "pine",
            "name": "松烟青",
            "colors": [
              "#ECEFE4",
              "#2F5D4A",
              "#16221A"
            ],
            "file": "poster/palettes/09-orient-pine.webp",
            "thumb": "_thumbs/poster__palettes__09-orient-pine.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?palette=pine"
          },
          {
            "id": "inkgold",
            "name": "乌金墨纸",
            "colors": [
              "#13120F",
              "#C9A45C",
              "#F2EBDC"
            ],
            "file": "poster/palettes/09-orient-inkgold.webp",
            "thumb": "_thumbs/poster__palettes__09-orient-inkgold.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?palette=inkgold"
          },
          {
            "id": "ochre",
            "name": "赭石宣纸",
            "colors": [
              "#F4EDE0",
              "#B87A2E",
              "#2A1E12"
            ],
            "file": "poster/palettes/09-orient-ochre.webp",
            "thumb": "_thumbs/poster__palettes__09-orient-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?palette=ochre"
          },
          {
            "id": "plum",
            "name": "胭脂墨纸",
            "colors": [
              "#171014",
              "#C25C74",
              "#F4EBEC"
            ],
            "file": "poster/palettes/09-orient-plum.webp",
            "thumb": "_thumbs/poster__palettes__09-orient-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?palette=plum"
          }
        ]
      },
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "朱砂宣纸（默认）",
            "colors": [
              "#F2ECDF",
              "#B4462C",
              "#1F1B15"
            ],
            "file": "poster/demo-09-candle.webp",
            "thumb": "_thumbs/poster__demo-09-candle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?demo=candle-orient"
          },
          {
            "id": "indigo",
            "name": "靛青宣纸",
            "colors": [
              "#EDF1F4",
              "#2C4E7A",
              "#14202C"
            ],
            "file": "poster/palettes/demo-09-candle-indigo.webp",
            "thumb": "_thumbs/poster__palettes__demo-09-candle-indigo.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?demo=candle-orient&palette=indigo"
          },
          {
            "id": "pine",
            "name": "松烟青",
            "colors": [
              "#ECEFE4",
              "#2F5D4A",
              "#16221A"
            ],
            "file": "poster/palettes/demo-09-candle-pine.webp",
            "thumb": "_thumbs/poster__palettes__demo-09-candle-pine.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?demo=candle-orient&palette=pine"
          },
          {
            "id": "inkgold",
            "name": "乌金墨纸",
            "colors": [
              "#13120F",
              "#C9A45C",
              "#F2EBDC"
            ],
            "file": "poster/palettes/demo-09-candle-inkgold.webp",
            "thumb": "_thumbs/poster__palettes__demo-09-candle-inkgold.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?demo=candle-orient&palette=inkgold"
          },
          {
            "id": "ochre",
            "name": "赭石宣纸",
            "colors": [
              "#F4EDE0",
              "#B87A2E",
              "#2A1E12"
            ],
            "file": "poster/palettes/demo-09-candle-ochre.webp",
            "thumb": "_thumbs/poster__palettes__demo-09-candle-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?demo=candle-orient&palette=ochre"
          },
          {
            "id": "plum",
            "name": "胭脂墨纸",
            "colors": [
              "#171014",
              "#C25C74",
              "#F4EBEC"
            ],
            "file": "poster/palettes/demo-09-candle-plum.webp",
            "thumb": "_thumbs/poster__palettes__demo-09-candle-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/09-orient.html?demo=candle-orient&palette=plum"
          }
        ]
      }
    ]
  },
  {
    "id": "10-cinematic",
    "no": "10",
    "name": "电影宽银幕",
    "en": "Cinematic",
    "desc": "深黑底配居中片名式大标题，主图以宽银幕画幅横贯全幅、上下渐隐入黑；卖点像片尾字幕居中三栏，二维码与品牌字压轴。仪式感最强，适合品牌大片与上新主角。",
    "tags": [
      "宽幅主图",
      "居中对称",
      "电影感",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "黑金（默认）",
            "colors": [
              "#0F0E0C",
              "#E3B873",
              "#F5EFE3"
            ],
            "file": "poster/10-cinematic.webp",
            "thumb": "_thumbs/poster__10-cinematic.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html"
          },
          {
            "id": "silver",
            "name": "银幕黑白",
            "colors": [
              "#0C0C0D",
              "#C9CDD2",
              "#F4EFE6"
            ],
            "file": "poster/palettes/10-cinematic-silver.webp",
            "thumb": "_thumbs/poster__palettes__10-cinematic-silver.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?palette=silver"
          },
          {
            "id": "wine",
            "name": "酒红剧场",
            "colors": [
              "#170B0E",
              "#E6B98B",
              "#F6EDE2"
            ],
            "file": "poster/palettes/10-cinematic-wine.webp",
            "thumb": "_thumbs/poster__palettes__10-cinematic-wine.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?palette=wine"
          },
          {
            "id": "navy",
            "name": "午夜蓝调",
            "colors": [
              "#0A1020",
              "#A9C1E8",
              "#F0F2F6"
            ],
            "file": "poster/palettes/10-cinematic-navy.webp",
            "thumb": "_thumbs/poster__palettes__10-cinematic-navy.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?palette=navy"
          },
          {
            "id": "emerald",
            "name": "祖母绿剧场",
            "colors": [
              "#091713",
              "#9FD3B4",
              "#EEF4EE"
            ],
            "file": "poster/palettes/10-cinematic-emerald.webp",
            "thumb": "_thumbs/poster__palettes__10-cinematic-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?palette=emerald"
          },
          {
            "id": "bronze",
            "name": "古铜剧场",
            "colors": [
              "#16100A",
              "#D4A46C",
              "#F6EDE0"
            ],
            "file": "poster/palettes/10-cinematic-bronze.webp",
            "thumb": "_thumbs/poster__palettes__10-cinematic-bronze.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?palette=bronze"
          }
        ]
      },
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "黑金（默认）",
            "colors": [
              "#0F0E0C",
              "#E3B873",
              "#F5EFE3"
            ],
            "file": "poster/demo-10-serum.webp",
            "thumb": "_thumbs/poster__demo-10-serum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?demo=serum-cinema"
          },
          {
            "id": "silver",
            "name": "银幕黑白",
            "colors": [
              "#0C0C0D",
              "#C9CDD2",
              "#F4EFE6"
            ],
            "file": "poster/palettes/demo-10-serum-silver.webp",
            "thumb": "_thumbs/poster__palettes__demo-10-serum-silver.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?demo=serum-cinema&palette=silver"
          },
          {
            "id": "wine",
            "name": "酒红剧场",
            "colors": [
              "#170B0E",
              "#E6B98B",
              "#F6EDE2"
            ],
            "file": "poster/palettes/demo-10-serum-wine.webp",
            "thumb": "_thumbs/poster__palettes__demo-10-serum-wine.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?demo=serum-cinema&palette=wine"
          },
          {
            "id": "navy",
            "name": "午夜蓝调",
            "colors": [
              "#0A1020",
              "#A9C1E8",
              "#F0F2F6"
            ],
            "file": "poster/palettes/demo-10-serum-navy.webp",
            "thumb": "_thumbs/poster__palettes__demo-10-serum-navy.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?demo=serum-cinema&palette=navy"
          },
          {
            "id": "emerald",
            "name": "祖母绿剧场",
            "colors": [
              "#091713",
              "#9FD3B4",
              "#EEF4EE"
            ],
            "file": "poster/palettes/demo-10-serum-emerald.webp",
            "thumb": "_thumbs/poster__palettes__demo-10-serum-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?demo=serum-cinema&palette=emerald"
          },
          {
            "id": "bronze",
            "name": "古铜剧场",
            "colors": [
              "#16100A",
              "#D4A46C",
              "#F6EDE0"
            ],
            "file": "poster/palettes/demo-10-serum-bronze.webp",
            "thumb": "_thumbs/poster__palettes__demo-10-serum-bronze.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/10-cinematic.html?demo=serum-cinema&palette=bronze"
          }
        ]
      }
    ]
  },
  {
    "id": "11-supertype",
    "no": "11",
    "name": "荧光大字",
    "en": "Supertype",
    "desc": "整版荧光色铺底，152px 巨幅标题中关键词做镂空描边；左侧主图带硬投影色块，右侧竖列卖点与大号 N°01，底部黑色跑马灯条收口。张扬、醒目，适合年轻品牌主推款。",
    "tags": [
      "超级大字",
      "镂空描边",
      "撞色",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "荧光绿（默认）",
            "colors": [
              "#C9DC4E",
              "#1B1A16",
              "#F7F2E4"
            ],
            "file": "poster/11-supertype.webp",
            "thumb": "_thumbs/poster__11-supertype.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html"
          },
          {
            "id": "electric",
            "name": "电光蓝",
            "colors": [
              "#2F5BFF",
              "#F5F2E6",
              "#0B1440"
            ],
            "file": "poster/palettes/11-supertype-electric.webp",
            "thumb": "_thumbs/poster__palettes__11-supertype-electric.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?palette=electric"
          },
          {
            "id": "coral",
            "name": "珊瑚橘",
            "colors": [
              "#FF6B4A",
              "#1C0F0A",
              "#FFD9CF"
            ],
            "file": "poster/palettes/11-supertype-coral.webp",
            "thumb": "_thumbs/poster__palettes__11-supertype-coral.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?palette=coral"
          },
          {
            "id": "butter",
            "name": "奶油黄",
            "colors": [
              "#F4D64E",
              "#1A1608",
              "#FFF4C2"
            ],
            "file": "poster/palettes/11-supertype-butter.webp",
            "thumb": "_thumbs/poster__palettes__11-supertype-butter.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?palette=butter"
          },
          {
            "id": "magenta",
            "name": "品红",
            "colors": [
              "#E62E8A",
              "#FFF2F8",
              "#FFF2F8"
            ],
            "file": "poster/palettes/11-supertype-magenta.webp",
            "thumb": "_thumbs/poster__palettes__11-supertype-magenta.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?palette=magenta"
          },
          {
            "id": "mint",
            "name": "薄荷绿",
            "colors": [
              "#3ED9A4",
              "#0B2620",
              "#0B2620"
            ],
            "file": "poster/palettes/11-supertype-mint.webp",
            "thumb": "_thumbs/poster__palettes__11-supertype-mint.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?palette=mint"
          }
        ]
      },
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "荧光绿（默认）",
            "colors": [
              "#C9DC4E",
              "#1B1A16",
              "#F7F2E4"
            ],
            "file": "poster/demo-11-bottle.webp",
            "thumb": "_thumbs/poster__demo-11-bottle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?demo=bottle-super"
          },
          {
            "id": "electric",
            "name": "电光蓝",
            "colors": [
              "#2F5BFF",
              "#F5F2E6",
              "#0B1440"
            ],
            "file": "poster/palettes/demo-11-bottle-electric.webp",
            "thumb": "_thumbs/poster__palettes__demo-11-bottle-electric.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?demo=bottle-super&palette=electric"
          },
          {
            "id": "coral",
            "name": "珊瑚橘",
            "colors": [
              "#FF6B4A",
              "#1C0F0A",
              "#FFD9CF"
            ],
            "file": "poster/palettes/demo-11-bottle-coral.webp",
            "thumb": "_thumbs/poster__palettes__demo-11-bottle-coral.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?demo=bottle-super&palette=coral"
          },
          {
            "id": "butter",
            "name": "奶油黄",
            "colors": [
              "#F4D64E",
              "#1A1608",
              "#FFF4C2"
            ],
            "file": "poster/palettes/demo-11-bottle-butter.webp",
            "thumb": "_thumbs/poster__palettes__demo-11-bottle-butter.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?demo=bottle-super&palette=butter"
          },
          {
            "id": "magenta",
            "name": "品红",
            "colors": [
              "#E62E8A",
              "#FFF2F8",
              "#FFF2F8"
            ],
            "file": "poster/palettes/demo-11-bottle-magenta.webp",
            "thumb": "_thumbs/poster__palettes__demo-11-bottle-magenta.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?demo=bottle-super&palette=magenta"
          },
          {
            "id": "mint",
            "name": "薄荷绿",
            "colors": [
              "#3ED9A4",
              "#0B2620",
              "#0B2620"
            ],
            "file": "poster/palettes/demo-11-bottle-mint.webp",
            "thumb": "_thumbs/poster__palettes__demo-11-bottle-mint.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/11-supertype.html?demo=bottle-super&palette=mint"
          }
        ]
      }
    ]
  },
  {
    "id": "12-grand-cover",
    "no": "12",
    "name": "国际大刊",
    "en": "Grand Cover",
    "desc": "象牙纸底托起整幅 Didone 大刊头，左侧竖排封面导读，右侧主图叠压一块错位色板；底部条码、刊号与竖排版权小字收口，像一本国际时尚杂志的创刊号封面，干净、锋利、气场全开。",
    "tags": [
      "国际范",
      "Didone 刊头",
      "错位色板",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "象牙黄铜（默认）",
            "colors": [
              "#F4F0E7",
              "#B8893F",
              "#15140F"
            ],
            "file": "poster/12-grand-cover.webp",
            "thumb": "_thumbs/poster__12-grand-cover.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html"
          },
          {
            "id": "midnight",
            "name": "午夜蓝金",
            "colors": [
              "#0F1A2C",
              "#C9A45C",
              "#F2EEE2"
            ],
            "file": "poster/palettes/12-grand-cover-midnight.webp",
            "thumb": "_thumbs/poster__palettes__12-grand-cover-midnight.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?palette=midnight"
          },
          {
            "id": "cobalt",
            "name": "钴蓝纸白",
            "colors": [
              "#F2F0EA",
              "#1D3FD6",
              "#10131C"
            ],
            "file": "poster/palettes/12-grand-cover-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__12-grand-cover-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?palette=cobalt"
          },
          {
            "id": "rose",
            "name": "胭脂玫瑰",
            "colors": [
              "#F6ECE9",
              "#9E2B3E",
              "#2A1418"
            ],
            "file": "poster/palettes/12-grand-cover-rose.webp",
            "thumb": "_thumbs/poster__palettes__12-grand-cover-rose.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?palette=rose"
          },
          {
            "id": "emerald",
            "name": "墨绿金",
            "colors": [
              "#0D1C18",
              "#D6B77E",
              "#F2EEE2"
            ],
            "file": "poster/palettes/12-grand-cover-emerald.webp",
            "thumb": "_thumbs/poster__palettes__12-grand-cover-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?palette=emerald"
          },
          {
            "id": "charcoal",
            "name": "炭灰银",
            "colors": [
              "#161616",
              "#C4C8CE",
              "#F2F1EC"
            ],
            "file": "poster/palettes/12-grand-cover-charcoal.webp",
            "thumb": "_thumbs/poster__palettes__12-grand-cover-charcoal.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?palette=charcoal"
          }
        ]
      },
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "象牙黄铜（默认）",
            "colors": [
              "#F4F0E7",
              "#B8893F",
              "#15140F"
            ],
            "file": "poster/demo-12-candle.webp",
            "thumb": "_thumbs/poster__demo-12-candle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?demo=candle-grand"
          },
          {
            "id": "midnight",
            "name": "午夜蓝金",
            "colors": [
              "#0F1A2C",
              "#C9A45C",
              "#F2EEE2"
            ],
            "file": "poster/palettes/demo-12-candle-midnight.webp",
            "thumb": "_thumbs/poster__palettes__demo-12-candle-midnight.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?demo=candle-grand&palette=midnight"
          },
          {
            "id": "cobalt",
            "name": "钴蓝纸白",
            "colors": [
              "#F2F0EA",
              "#1D3FD6",
              "#10131C"
            ],
            "file": "poster/palettes/demo-12-candle-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__demo-12-candle-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?demo=candle-grand&palette=cobalt"
          },
          {
            "id": "rose",
            "name": "胭脂玫瑰",
            "colors": [
              "#F6ECE9",
              "#9E2B3E",
              "#2A1418"
            ],
            "file": "poster/palettes/demo-12-candle-rose.webp",
            "thumb": "_thumbs/poster__palettes__demo-12-candle-rose.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?demo=candle-grand&palette=rose"
          },
          {
            "id": "emerald",
            "name": "墨绿金",
            "colors": [
              "#0D1C18",
              "#D6B77E",
              "#F2EEE2"
            ],
            "file": "poster/palettes/demo-12-candle-emerald.webp",
            "thumb": "_thumbs/poster__palettes__demo-12-candle-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?demo=candle-grand&palette=emerald"
          },
          {
            "id": "charcoal",
            "name": "炭灰银",
            "colors": [
              "#161616",
              "#C4C8CE",
              "#F2F1EC"
            ],
            "file": "poster/palettes/demo-12-candle-charcoal.webp",
            "thumb": "_thumbs/poster__palettes__demo-12-candle-charcoal.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/12-grand-cover.html?demo=candle-grand&palette=charcoal"
          }
        ]
      }
    ]
  },
  {
    "id": "13-swiss-bold",
    "no": "13",
    "name": "瑞士宣言",
    "en": "Swiss Bold",
    "desc": "高饱和钴蓝铺底，无衬线巨幅标题里关键词反白成色块；主图嵌进奶油色窗口并压一块硬投影，右栏 N°01、卖点与二维码严格对齐网格，底部反色条收口。国际主义平面风格，简洁、强硬、过目不忘。",
    "tags": [
      "瑞士国际",
      "高饱和撞色",
      "反白色块",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "朱红（默认）",
            "colors": [
              "#DE3B2A",
              "#F7F2E4",
              "#2A0B07"
            ],
            "file": "poster/13-swiss-bold.webp",
            "thumb": "_thumbs/poster__13-swiss-bold.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html"
          },
          {
            "id": "noir",
            "name": "墨黑金",
            "colors": [
              "#111110",
              "#C8A566",
              "#F4F0E4"
            ],
            "file": "poster/palettes/13-swiss-bold-noir.webp",
            "thumb": "_thumbs/poster__palettes__13-swiss-bold-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?palette=noir"
          },
          {
            "id": "saffron",
            "name": "藏红花",
            "colors": [
              "#F2B705",
              "#1A1405",
              "#3A2E08"
            ],
            "file": "poster/palettes/13-swiss-bold-saffron.webp",
            "thumb": "_thumbs/poster__palettes__13-swiss-bold-saffron.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?palette=saffron"
          },
          {
            "id": "forest",
            "name": "森林绿",
            "colors": [
              "#0F5138",
              "#F4F1E2",
              "#06251A"
            ],
            "file": "poster/palettes/13-swiss-bold-forest.webp",
            "thumb": "_thumbs/poster__palettes__13-swiss-bold-forest.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?palette=forest"
          },
          {
            "id": "magenta",
            "name": "品红宣言",
            "colors": [
              "#D91E6F",
              "#FFF4F8",
              "#160A14"
            ],
            "file": "poster/palettes/13-swiss-bold-magenta.webp",
            "thumb": "_thumbs/poster__palettes__13-swiss-bold-magenta.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?palette=magenta"
          },
          {
            "id": "sky",
            "name": "天蓝宣言",
            "colors": [
              "#0FA3D8",
              "#F4FBFF",
              "#062230"
            ],
            "file": "poster/palettes/13-swiss-bold-sky.webp",
            "thumb": "_thumbs/poster__palettes__13-swiss-bold-sky.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?palette=sky"
          }
        ]
      },
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "朱红（默认）",
            "colors": [
              "#DE3B2A",
              "#F7F2E4",
              "#2A0B07"
            ],
            "file": "poster/demo-13-serum.webp",
            "thumb": "_thumbs/poster__demo-13-serum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?demo=serum-swiss"
          },
          {
            "id": "noir",
            "name": "墨黑金",
            "colors": [
              "#111110",
              "#C8A566",
              "#F4F0E4"
            ],
            "file": "poster/palettes/demo-13-serum-noir.webp",
            "thumb": "_thumbs/poster__palettes__demo-13-serum-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?demo=serum-swiss&palette=noir"
          },
          {
            "id": "saffron",
            "name": "藏红花",
            "colors": [
              "#F2B705",
              "#1A1405",
              "#3A2E08"
            ],
            "file": "poster/palettes/demo-13-serum-saffron.webp",
            "thumb": "_thumbs/poster__palettes__demo-13-serum-saffron.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?demo=serum-swiss&palette=saffron"
          },
          {
            "id": "forest",
            "name": "森林绿",
            "colors": [
              "#0F5138",
              "#F4F1E2",
              "#06251A"
            ],
            "file": "poster/palettes/demo-13-serum-forest.webp",
            "thumb": "_thumbs/poster__palettes__demo-13-serum-forest.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?demo=serum-swiss&palette=forest"
          },
          {
            "id": "magenta",
            "name": "品红宣言",
            "colors": [
              "#D91E6F",
              "#FFF4F8",
              "#160A14"
            ],
            "file": "poster/palettes/demo-13-serum-magenta.webp",
            "thumb": "_thumbs/poster__palettes__demo-13-serum-magenta.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?demo=serum-swiss&palette=magenta"
          },
          {
            "id": "sky",
            "name": "天蓝宣言",
            "colors": [
              "#0FA3D8",
              "#F4FBFF",
              "#062230"
            ],
            "file": "poster/palettes/demo-13-serum-sky.webp",
            "thumb": "_thumbs/poster__palettes__demo-13-serum-sky.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/13-swiss-bold.html?demo=serum-swiss&palette=sky"
          }
        ]
      }
    ]
  },
  {
    "id": "14-less",
    "no": "14",
    "name": "极简留白",
    "en": "Less",
    "desc": "衬线大字 ESSENCE 撑满版心，四周大量留白，小幅主图安静居中；图下只留一行衬线标题、品名与三栏轻卖点，底部小二维码与页码收尾。留白即奢侈，安静却有力量。",
    "tags": [
      "留白",
      "安静高级",
      "撑满大字",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "奶油橄榄（默认）",
            "colors": [
              "#F6F5EE",
              "#6C7A39",
              "#15140F"
            ],
            "file": "poster/14-less.webp",
            "thumb": "_thumbs/poster__14-less.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html"
          },
          {
            "id": "mist",
            "name": "雾霭蓝",
            "colors": [
              "#EFF2F4",
              "#3E6A8E",
              "#16202A"
            ],
            "file": "poster/palettes/14-less-mist.webp",
            "thumb": "_thumbs/poster__palettes__14-less-mist.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?palette=mist"
          },
          {
            "id": "noir",
            "name": "墨黑金",
            "colors": [
              "#0E0E0D",
              "#C8A566",
              "#F3EEE3"
            ],
            "file": "poster/palettes/14-less-noir.webp",
            "thumb": "_thumbs/poster__palettes__14-less-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?palette=noir"
          },
          {
            "id": "rose",
            "name": "干玫瑰",
            "colors": [
              "#F7ECE8",
              "#B4685C",
              "#2A1B18"
            ],
            "file": "poster/palettes/14-less-rose.webp",
            "thumb": "_thumbs/poster__palettes__14-less-rose.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?palette=rose"
          },
          {
            "id": "charcoal",
            "name": "炭灰",
            "colors": [
              "#ECECE8",
              "#4A4A45",
              "#181816"
            ],
            "file": "poster/palettes/14-less-charcoal.webp",
            "thumb": "_thumbs/poster__palettes__14-less-charcoal.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?palette=charcoal"
          },
          {
            "id": "cobalt",
            "name": "靛蓝纸白",
            "colors": [
              "#EDF1F8",
              "#2B4FD6",
              "#111C33"
            ],
            "file": "poster/palettes/14-less-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__14-less-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?palette=cobalt"
          }
        ]
      },
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "奶油橄榄（默认）",
            "colors": [
              "#F6F5EE",
              "#6C7A39",
              "#15140F"
            ],
            "file": "poster/demo-14-bottle.webp",
            "thumb": "_thumbs/poster__demo-14-bottle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?demo=bottle-less"
          },
          {
            "id": "mist",
            "name": "雾霭蓝",
            "colors": [
              "#EFF2F4",
              "#3E6A8E",
              "#16202A"
            ],
            "file": "poster/palettes/demo-14-bottle-mist.webp",
            "thumb": "_thumbs/poster__palettes__demo-14-bottle-mist.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?demo=bottle-less&palette=mist"
          },
          {
            "id": "noir",
            "name": "墨黑金",
            "colors": [
              "#0E0E0D",
              "#C8A566",
              "#F3EEE3"
            ],
            "file": "poster/palettes/demo-14-bottle-noir.webp",
            "thumb": "_thumbs/poster__palettes__demo-14-bottle-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?demo=bottle-less&palette=noir"
          },
          {
            "id": "rose",
            "name": "干玫瑰",
            "colors": [
              "#F7ECE8",
              "#B4685C",
              "#2A1B18"
            ],
            "file": "poster/palettes/demo-14-bottle-rose.webp",
            "thumb": "_thumbs/poster__palettes__demo-14-bottle-rose.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?demo=bottle-less&palette=rose"
          },
          {
            "id": "charcoal",
            "name": "炭灰",
            "colors": [
              "#ECECE8",
              "#4A4A45",
              "#181816"
            ],
            "file": "poster/palettes/demo-14-bottle-charcoal.webp",
            "thumb": "_thumbs/poster__palettes__demo-14-bottle-charcoal.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?demo=bottle-less&palette=charcoal"
          },
          {
            "id": "cobalt",
            "name": "靛蓝纸白",
            "colors": [
              "#EDF1F8",
              "#2B4FD6",
              "#111C33"
            ],
            "file": "poster/palettes/demo-14-bottle-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__demo-14-bottle-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/14-less.html?demo=bottle-less&palette=cobalt"
          }
        ]
      }
    ]
  },
  {
    "id": "15-noir",
    "no": "15",
    "name": "黑场剧场",
    "en": "Noir",
    "desc": "纯黑底上巨幅 Didone 刊头近乎顶边，香槟金细环围出一枚圆形画框，主图如聚光灯下的展品；衬线标题、金色品名与三栏卖点克制收束。黑金配色 + 圆形徽章构图，最像国际奢侈品牌的 campaign。",
    "tags": [
      "黑金",
      "圆形画框",
      "奢侈感",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "曜石黑金（默认）",
            "colors": [
              "#0A0A09",
              "#C8A566",
              "#F3EEE2"
            ],
            "file": "poster/15-noir.webp",
            "thumb": "_thumbs/poster__15-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html"
          },
          {
            "id": "emerald",
            "name": "墨绿金",
            "colors": [
              "#0C1A15",
              "#D6B77E",
              "#F1EDE0"
            ],
            "file": "poster/palettes/15-noir-emerald.webp",
            "thumb": "_thumbs/poster__palettes__15-noir-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?palette=emerald"
          },
          {
            "id": "burgundy",
            "name": "酒红金",
            "colors": [
              "#1A0A0E",
              "#D9B48A",
              "#F4ECE0"
            ],
            "file": "poster/palettes/15-noir-burgundy.webp",
            "thumb": "_thumbs/poster__palettes__15-noir-burgundy.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?palette=burgundy"
          },
          {
            "id": "midnight",
            "name": "午夜蓝银",
            "colors": [
              "#0A101C",
              "#C3CCD9",
              "#F0F1F4"
            ],
            "file": "poster/palettes/15-noir-midnight.webp",
            "thumb": "_thumbs/poster__palettes__15-noir-midnight.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?palette=midnight"
          },
          {
            "id": "plum",
            "name": "深紫鎏金",
            "colors": [
              "#190E1E",
              "#D9B88A",
              "#F4ECF2"
            ],
            "file": "poster/palettes/15-noir-plum.webp",
            "thumb": "_thumbs/poster__palettes__15-noir-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?palette=plum"
          },
          {
            "id": "bronze",
            "name": "古铜鎏金",
            "colors": [
              "#1A110A",
              "#D29E63",
              "#F5EBDD"
            ],
            "file": "poster/palettes/15-noir-bronze.webp",
            "thumb": "_thumbs/poster__palettes__15-noir-bronze.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?palette=bronze"
          }
        ]
      },
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "曜石黑金（默认）",
            "colors": [
              "#0A0A09",
              "#C8A566",
              "#F3EEE2"
            ],
            "file": "poster/demo-15-candle.webp",
            "thumb": "_thumbs/poster__demo-15-candle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?demo=candle-noir"
          },
          {
            "id": "emerald",
            "name": "墨绿金",
            "colors": [
              "#0C1A15",
              "#D6B77E",
              "#F1EDE0"
            ],
            "file": "poster/palettes/demo-15-candle-emerald.webp",
            "thumb": "_thumbs/poster__palettes__demo-15-candle-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?demo=candle-noir&palette=emerald"
          },
          {
            "id": "burgundy",
            "name": "酒红金",
            "colors": [
              "#1A0A0E",
              "#D9B48A",
              "#F4ECE0"
            ],
            "file": "poster/palettes/demo-15-candle-burgundy.webp",
            "thumb": "_thumbs/poster__palettes__demo-15-candle-burgundy.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?demo=candle-noir&palette=burgundy"
          },
          {
            "id": "midnight",
            "name": "午夜蓝银",
            "colors": [
              "#0A101C",
              "#C3CCD9",
              "#F0F1F4"
            ],
            "file": "poster/palettes/demo-15-candle-midnight.webp",
            "thumb": "_thumbs/poster__palettes__demo-15-candle-midnight.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?demo=candle-noir&palette=midnight"
          },
          {
            "id": "plum",
            "name": "深紫鎏金",
            "colors": [
              "#190E1E",
              "#D9B88A",
              "#F4ECF2"
            ],
            "file": "poster/palettes/demo-15-candle-plum.webp",
            "thumb": "_thumbs/poster__palettes__demo-15-candle-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?demo=candle-noir&palette=plum"
          },
          {
            "id": "bronze",
            "name": "古铜鎏金",
            "colors": [
              "#1A110A",
              "#D29E63",
              "#F5EBDD"
            ],
            "file": "poster/palettes/demo-15-candle-bronze.webp",
            "thumb": "_thumbs/poster__palettes__demo-15-candle-bronze.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/15-noir.html?demo=candle-noir&palette=bronze"
          }
        ]
      }
    ]
  },
  {
    "id": "16-construct",
    "no": "16",
    "name": "构成主义",
    "en": "Construct",
    "desc": "包豪斯式非对称网格，粗黑线把版面一刀切成左右两半：左侧高饱和巨幅色块上顶出出血的「01」与竖排系列字，右侧主图贯通到底、压一条深色品名带；下方无衬线大标题与三栏卖点利落收口。色块与线条的张力，最有当代艺术展海报的锋利感。",
    "tags": [
      "包豪斯",
      "巨幅色块",
      "出血数字",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "克莱因蓝（默认）",
            "colors": [
              "#F2EDE3",
              "#1C36D6",
              "#F5F1E4"
            ],
            "file": "poster/16-construct.webp",
            "thumb": "_thumbs/poster__16-construct.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html"
          },
          {
            "id": "vermilion",
            "name": "朱红构成",
            "colors": [
              "#F2EDE3",
              "#DE3B2A",
              "#FFF6EE"
            ],
            "file": "poster/palettes/16-construct-vermilion.webp",
            "thumb": "_thumbs/poster__palettes__16-construct-vermilion.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?palette=vermilion"
          },
          {
            "id": "emerald",
            "name": "松绿构成",
            "colors": [
              "#F2EDE3",
              "#0F5138",
              "#F2F0E2"
            ],
            "file": "poster/palettes/16-construct-emerald.webp",
            "thumb": "_thumbs/poster__palettes__16-construct-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?palette=emerald"
          },
          {
            "id": "saffron",
            "name": "藏红花",
            "colors": [
              "#F2EDE3",
              "#E5A91C",
              "#1C1606"
            ],
            "file": "poster/palettes/16-construct-saffron.webp",
            "thumb": "_thumbs/poster__palettes__16-construct-saffron.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?palette=saffron"
          },
          {
            "id": "ink",
            "name": "墨黑构成",
            "colors": [
              "#F2EDE3",
              "#161512",
              "#F5F1E4"
            ],
            "file": "poster/palettes/16-construct-ink.webp",
            "thumb": "_thumbs/poster__palettes__16-construct-ink.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?palette=ink"
          },
          {
            "id": "plum",
            "name": "深紫构成",
            "colors": [
              "#F2EDE3",
              "#5B2359",
              "#F7EEF4"
            ],
            "file": "poster/palettes/16-construct-plum.webp",
            "thumb": "_thumbs/poster__palettes__16-construct-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?palette=plum"
          }
        ]
      },
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "克莱因蓝（默认）",
            "colors": [
              "#F2EDE3",
              "#1C36D6",
              "#F5F1E4"
            ],
            "file": "poster/demo-16-candle.webp",
            "thumb": "_thumbs/poster__demo-16-candle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?demo=candle-construct"
          },
          {
            "id": "vermilion",
            "name": "朱红构成",
            "colors": [
              "#F2EDE3",
              "#DE3B2A",
              "#FFF6EE"
            ],
            "file": "poster/palettes/demo-16-candle-vermilion.webp",
            "thumb": "_thumbs/poster__palettes__demo-16-candle-vermilion.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?demo=candle-construct&palette=vermilion"
          },
          {
            "id": "emerald",
            "name": "松绿构成",
            "colors": [
              "#F2EDE3",
              "#0F5138",
              "#F2F0E2"
            ],
            "file": "poster/palettes/demo-16-candle-emerald.webp",
            "thumb": "_thumbs/poster__palettes__demo-16-candle-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?demo=candle-construct&palette=emerald"
          },
          {
            "id": "saffron",
            "name": "藏红花",
            "colors": [
              "#F2EDE3",
              "#E5A91C",
              "#1C1606"
            ],
            "file": "poster/palettes/demo-16-candle-saffron.webp",
            "thumb": "_thumbs/poster__palettes__demo-16-candle-saffron.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?demo=candle-construct&palette=saffron"
          },
          {
            "id": "ink",
            "name": "墨黑构成",
            "colors": [
              "#F2EDE3",
              "#161512",
              "#F5F1E4"
            ],
            "file": "poster/palettes/demo-16-candle-ink.webp",
            "thumb": "_thumbs/poster__palettes__demo-16-candle-ink.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?demo=candle-construct&palette=ink"
          },
          {
            "id": "plum",
            "name": "深紫构成",
            "colors": [
              "#F2EDE3",
              "#5B2359",
              "#F7EEF4"
            ],
            "file": "poster/palettes/demo-16-candle-plum.webp",
            "thumb": "_thumbs/poster__palettes__demo-16-candle-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/16-construct.html?demo=candle-construct&palette=plum"
          }
        ]
      }
    ]
  },
  {
    "id": "17-vertical",
    "no": "17",
    "name": "竖栏",
    "en": "Vertical",
    "desc": "象牙纸底上，左侧带细框的主图与衬线标题、三栏卖点安静排布；右侧一整条高饱和竖栏里，竖排中文大标题自上而下倾泻，关键词反白成章。横竖对照、东西合璧，留白与色栏的体量对峙，简洁却极具东方现代主义气场。",
    "tags": [
      "竖排大字",
      "色栏对峙",
      "东方现代",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "朱砂宣纸（默认）",
            "colors": [
              "#F5F1E8",
              "#B4462C",
              "#F7F2E6"
            ],
            "file": "poster/17-vertical.webp",
            "thumb": "_thumbs/poster__17-vertical.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html"
          },
          {
            "id": "cobalt",
            "name": "靛蓝竖栏",
            "colors": [
              "#F5F1E8",
              "#1C36D6",
              "#F5F2E6"
            ],
            "file": "poster/palettes/17-vertical-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__17-vertical-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?palette=cobalt"
          },
          {
            "id": "emerald",
            "name": "松烟青",
            "colors": [
              "#F5F1E8",
              "#1F5D4A",
              "#F2F0E2"
            ],
            "file": "poster/palettes/17-vertical-emerald.webp",
            "thumb": "_thumbs/poster__palettes__17-vertical-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?palette=emerald"
          },
          {
            "id": "noir",
            "name": "乌金墨",
            "colors": [
              "#F5F1E8",
              "#181715",
              "#F5F1E4"
            ],
            "file": "poster/palettes/17-vertical-noir.webp",
            "thumb": "_thumbs/poster__palettes__17-vertical-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?palette=noir"
          },
          {
            "id": "ochre",
            "name": "赭石金",
            "colors": [
              "#F5F1E8",
              "#B87A2E",
              "#FBF5E8"
            ],
            "file": "poster/palettes/17-vertical-ochre.webp",
            "thumb": "_thumbs/poster__palettes__17-vertical-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?palette=ochre"
          },
          {
            "id": "plum",
            "name": "胭脂紫",
            "colors": [
              "#F5F1E8",
              "#7A2448",
              "#F8EEF2"
            ],
            "file": "poster/palettes/17-vertical-plum.webp",
            "thumb": "_thumbs/poster__palettes__17-vertical-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?palette=plum"
          }
        ]
      },
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "朱砂宣纸（默认）",
            "colors": [
              "#F5F1E8",
              "#B4462C",
              "#F7F2E6"
            ],
            "file": "poster/demo-17-bottle.webp",
            "thumb": "_thumbs/poster__demo-17-bottle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?demo=bottle-vertical"
          },
          {
            "id": "cobalt",
            "name": "靛蓝竖栏",
            "colors": [
              "#F5F1E8",
              "#1C36D6",
              "#F5F2E6"
            ],
            "file": "poster/palettes/demo-17-bottle-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__demo-17-bottle-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?demo=bottle-vertical&palette=cobalt"
          },
          {
            "id": "emerald",
            "name": "松烟青",
            "colors": [
              "#F5F1E8",
              "#1F5D4A",
              "#F2F0E2"
            ],
            "file": "poster/palettes/demo-17-bottle-emerald.webp",
            "thumb": "_thumbs/poster__palettes__demo-17-bottle-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?demo=bottle-vertical&palette=emerald"
          },
          {
            "id": "noir",
            "name": "乌金墨",
            "colors": [
              "#F5F1E8",
              "#181715",
              "#F5F1E4"
            ],
            "file": "poster/palettes/demo-17-bottle-noir.webp",
            "thumb": "_thumbs/poster__palettes__demo-17-bottle-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?demo=bottle-vertical&palette=noir"
          },
          {
            "id": "ochre",
            "name": "赭石金",
            "colors": [
              "#F5F1E8",
              "#B87A2E",
              "#FBF5E8"
            ],
            "file": "poster/palettes/demo-17-bottle-ochre.webp",
            "thumb": "_thumbs/poster__palettes__demo-17-bottle-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?demo=bottle-vertical&palette=ochre"
          },
          {
            "id": "plum",
            "name": "胭脂紫",
            "colors": [
              "#F5F1E8",
              "#7A2448",
              "#F8EEF2"
            ],
            "file": "poster/palettes/demo-17-bottle-plum.webp",
            "thumb": "_thumbs/poster__palettes__demo-17-bottle-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/17-vertical.html?demo=bottle-vertical&palette=plum"
          }
        ]
      }
    ]
  },
  {
    "id": "18-montage",
    "no": "18",
    "name": "蒙太奇",
    "en": "Montage",
    "desc": "上下两条平行斜切色带，把整幅出血主图夹成一道斜向的纯影像带：赤陶色上带托起衬线大标题与下划线，纸色下带收束品名、卖点与二维码。斜切统一、影像呼吸，像一本当代艺术杂志的跨页 montage。",
    "tags": [
      "平行斜切",
      "全出血",
      "影像带",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "赤陶赭红（默认）",
            "colors": [
              "#F2EDE3",
              "#8F3420",
              "#171512"
            ],
            "file": "poster/18-montage.webp",
            "thumb": "_thumbs/poster__18-montage.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html"
          },
          {
            "id": "cobalt",
            "name": "克莱因蓝",
            "colors": [
              "#F2EDE3",
              "#1C36D6",
              "#F5F1E4"
            ],
            "file": "poster/palettes/18-montage-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__18-montage-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?palette=cobalt"
          },
          {
            "id": "emerald",
            "name": "墨绿",
            "colors": [
              "#F2EDE3",
              "#0F5138",
              "#F2F0E2"
            ],
            "file": "poster/palettes/18-montage-emerald.webp",
            "thumb": "_thumbs/poster__palettes__18-montage-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?palette=emerald"
          },
          {
            "id": "noir",
            "name": "墨黑",
            "colors": [
              "#F2EDE3",
              "#161512",
              "#F5F1E4"
            ],
            "file": "poster/palettes/18-montage-noir.webp",
            "thumb": "_thumbs/poster__palettes__18-montage-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?palette=noir"
          },
          {
            "id": "plum",
            "name": "深紫",
            "colors": [
              "#F2EDE3",
              "#5B2359",
              "#F7EEF4"
            ],
            "file": "poster/palettes/18-montage-plum.webp",
            "thumb": "_thumbs/poster__palettes__18-montage-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?palette=plum"
          },
          {
            "id": "saffron",
            "name": "藏红花",
            "colors": [
              "#F2EDE3",
              "#E5A91C",
              "#1C1606"
            ],
            "file": "poster/palettes/18-montage-saffron.webp",
            "thumb": "_thumbs/poster__palettes__18-montage-saffron.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?palette=saffron"
          }
        ]
      },
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "赤陶赭红（默认）",
            "colors": [
              "#F2EDE3",
              "#8F3420",
              "#171512"
            ],
            "file": "poster/demo-18-serum.webp",
            "thumb": "_thumbs/poster__demo-18-serum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?demo=serum-montage"
          },
          {
            "id": "cobalt",
            "name": "克莱因蓝",
            "colors": [
              "#F2EDE3",
              "#1C36D6",
              "#F5F1E4"
            ],
            "file": "poster/palettes/demo-18-serum-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__demo-18-serum-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?demo=serum-montage&palette=cobalt"
          },
          {
            "id": "emerald",
            "name": "墨绿",
            "colors": [
              "#F2EDE3",
              "#0F5138",
              "#F2F0E2"
            ],
            "file": "poster/palettes/demo-18-serum-emerald.webp",
            "thumb": "_thumbs/poster__palettes__demo-18-serum-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?demo=serum-montage&palette=emerald"
          },
          {
            "id": "noir",
            "name": "墨黑",
            "colors": [
              "#F2EDE3",
              "#161512",
              "#F5F1E4"
            ],
            "file": "poster/palettes/demo-18-serum-noir.webp",
            "thumb": "_thumbs/poster__palettes__demo-18-serum-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?demo=serum-montage&palette=noir"
          },
          {
            "id": "plum",
            "name": "深紫",
            "colors": [
              "#F2EDE3",
              "#5B2359",
              "#F7EEF4"
            ],
            "file": "poster/palettes/demo-18-serum-plum.webp",
            "thumb": "_thumbs/poster__palettes__demo-18-serum-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?demo=serum-montage&palette=plum"
          },
          {
            "id": "saffron",
            "name": "藏红花",
            "colors": [
              "#F2EDE3",
              "#E5A91C",
              "#1C1606"
            ],
            "file": "poster/palettes/demo-18-serum-saffron.webp",
            "thumb": "_thumbs/poster__palettes__demo-18-serum-saffron.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/18-montage.html?demo=serum-montage&palette=saffron"
          }
        ]
      }
    ]
  },
  {
    "id": "19-film",
    "no": "19",
    "name": "胶片帧",
    "en": "Contact",
    "desc": "35mm 胶片接触印相：深色胶片带配齿孔、帧号与竖排参数，中央一格完整呈现产品、勾荧光绿细框，完整不裁切；下方衬线大标题与三栏卖点利落收尾。摄影编辑感十足，让产品自己讲故事。",
    "tags": [
      "胶片齿孔",
      "完整单帧",
      "帧号",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "荧光绿（默认）",
            "colors": [
              "#F1ECE2",
              "#C9DC4E",
              "#7F8F1E"
            ],
            "file": "poster/19-film.webp",
            "thumb": "_thumbs/poster__19-film.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html"
          },
          {
            "id": "vermilion",
            "name": "朱红",
            "colors": [
              "#F4EFE6",
              "#DE3B2A",
              "#A82A1C"
            ],
            "file": "poster/palettes/19-film-vermilion.webp",
            "thumb": "_thumbs/poster__palettes__19-film-vermilion.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?palette=vermilion"
          },
          {
            "id": "cobalt",
            "name": "钴蓝",
            "colors": [
              "#EEF1F8",
              "#3B6FE8",
              "#1C36D6"
            ],
            "file": "poster/palettes/19-film-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__19-film-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?palette=cobalt"
          },
          {
            "id": "emerald",
            "name": "松绿",
            "colors": [
              "#ECF3EE",
              "#4EC29A",
              "#1F6E52"
            ],
            "file": "poster/palettes/19-film-emerald.webp",
            "thumb": "_thumbs/poster__palettes__19-film-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?palette=emerald"
          },
          {
            "id": "ochre",
            "name": "赭石",
            "colors": [
              "#F6EFE2",
              "#E0A24A",
              "#9A6218"
            ],
            "file": "poster/palettes/19-film-ochre.webp",
            "thumb": "_thumbs/poster__palettes__19-film-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?palette=ochre"
          },
          {
            "id": "plum",
            "name": "胭脂紫",
            "colors": [
              "#F6ECF0",
              "#D9648C",
              "#9E2B56"
            ],
            "file": "poster/palettes/19-film-plum.webp",
            "thumb": "_thumbs/poster__palettes__19-film-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?palette=plum"
          }
        ]
      },
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "荧光绿（默认）",
            "colors": [
              "#F1ECE2",
              "#C9DC4E",
              "#7F8F1E"
            ],
            "file": "poster/demo-19-candle.webp",
            "thumb": "_thumbs/poster__demo-19-candle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?demo=candle-film"
          },
          {
            "id": "vermilion",
            "name": "朱红",
            "colors": [
              "#F4EFE6",
              "#DE3B2A",
              "#A82A1C"
            ],
            "file": "poster/palettes/demo-19-candle-vermilion.webp",
            "thumb": "_thumbs/poster__palettes__demo-19-candle-vermilion.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?demo=candle-film&palette=vermilion"
          },
          {
            "id": "cobalt",
            "name": "钴蓝",
            "colors": [
              "#EEF1F8",
              "#3B6FE8",
              "#1C36D6"
            ],
            "file": "poster/palettes/demo-19-candle-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__demo-19-candle-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?demo=candle-film&palette=cobalt"
          },
          {
            "id": "emerald",
            "name": "松绿",
            "colors": [
              "#ECF3EE",
              "#4EC29A",
              "#1F6E52"
            ],
            "file": "poster/palettes/demo-19-candle-emerald.webp",
            "thumb": "_thumbs/poster__palettes__demo-19-candle-emerald.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?demo=candle-film&palette=emerald"
          },
          {
            "id": "ochre",
            "name": "赭石",
            "colors": [
              "#F6EFE2",
              "#E0A24A",
              "#9A6218"
            ],
            "file": "poster/palettes/demo-19-candle-ochre.webp",
            "thumb": "_thumbs/poster__palettes__demo-19-candle-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?demo=candle-film&palette=ochre"
          },
          {
            "id": "plum",
            "name": "胭脂紫",
            "colors": [
              "#F6ECF0",
              "#D9648C",
              "#9E2B56"
            ],
            "file": "poster/palettes/demo-19-candle-plum.webp",
            "thumb": "_thumbs/poster__palettes__demo-19-candle-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/19-film.html?demo=candle-film&palette=plum"
          }
        ]
      }
    ]
  },
  {
    "id": "20-diptych",
    "no": "20",
    "name": "双帧叠影",
    "en": "Diptych",
    "desc": "暖象牙纸上，Didone 刊头与衬线大标题先定调；右侧竖长主图展全貌，左下叠压一枚酒红描边小框放局部特写，画中画层次让产品既可远观又可近赏；竖排标签、金句与三栏卖点从容收尾。大气、有纵深，兼具画册的克制与时尚大片的气场。",
    "tags": [
      "画中画",
      "叠压双帧",
      "局部特写",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "雪松白茶香氛蜡烛",
        "swatches": [
          {
            "id": "base",
            "name": "酒红象牙（默认）",
            "colors": [
              "#F3EFE6",
              "#9E2B3E",
              "#1A1814"
            ],
            "file": "poster/20-diptych.webp",
            "thumb": "_thumbs/poster__20-diptych.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html"
          },
          {
            "id": "cobalt",
            "name": "克莱因蓝",
            "colors": [
              "#F3EFE6",
              "#1C36D6",
              "#F5F1E4"
            ],
            "file": "poster/palettes/20-diptych-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__20-diptych-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?palette=cobalt"
          },
          {
            "id": "forest",
            "name": "墨绿",
            "colors": [
              "#F3EFE6",
              "#1F4D3B",
              "#F2F0E2"
            ],
            "file": "poster/palettes/20-diptych-forest.webp",
            "thumb": "_thumbs/poster__palettes__20-diptych-forest.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?palette=forest"
          },
          {
            "id": "ink",
            "name": "墨黑",
            "colors": [
              "#F3EFE6",
              "#161512",
              "#F5F1E4"
            ],
            "file": "poster/palettes/20-diptych-ink.webp",
            "thumb": "_thumbs/poster__palettes__20-diptych-ink.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?palette=ink"
          },
          {
            "id": "ochre",
            "name": "赭石金",
            "colors": [
              "#F3EFE6",
              "#B87A2E",
              "#FBF5E8"
            ],
            "file": "poster/palettes/20-diptych-ochre.webp",
            "thumb": "_thumbs/poster__palettes__20-diptych-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?palette=ochre"
          },
          {
            "id": "noir",
            "name": "暗夜鎏金",
            "colors": [
              "#14130F",
              "#C9A45C",
              "#F2EBDC"
            ],
            "file": "poster/palettes/20-diptych-noir.webp",
            "thumb": "_thumbs/poster__palettes__20-diptych-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?palette=noir"
          }
        ]
      },
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "酒红象牙（默认）",
            "colors": [
              "#F3EFE6",
              "#9E2B3E",
              "#1A1814"
            ],
            "file": "poster/demo-20-serum.webp",
            "thumb": "_thumbs/poster__demo-20-serum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?demo=serum-diptych"
          },
          {
            "id": "cobalt",
            "name": "克莱因蓝",
            "colors": [
              "#F3EFE6",
              "#1C36D6",
              "#F5F1E4"
            ],
            "file": "poster/palettes/demo-20-serum-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__demo-20-serum-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?demo=serum-diptych&palette=cobalt"
          },
          {
            "id": "forest",
            "name": "墨绿",
            "colors": [
              "#F3EFE6",
              "#1F4D3B",
              "#F2F0E2"
            ],
            "file": "poster/palettes/demo-20-serum-forest.webp",
            "thumb": "_thumbs/poster__palettes__demo-20-serum-forest.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?demo=serum-diptych&palette=forest"
          },
          {
            "id": "ink",
            "name": "墨黑",
            "colors": [
              "#F3EFE6",
              "#161512",
              "#F5F1E4"
            ],
            "file": "poster/palettes/demo-20-serum-ink.webp",
            "thumb": "_thumbs/poster__palettes__demo-20-serum-ink.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?demo=serum-diptych&palette=ink"
          },
          {
            "id": "ochre",
            "name": "赭石金",
            "colors": [
              "#F3EFE6",
              "#B87A2E",
              "#FBF5E8"
            ],
            "file": "poster/palettes/demo-20-serum-ochre.webp",
            "thumb": "_thumbs/poster__palettes__demo-20-serum-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?demo=serum-diptych&palette=ochre"
          },
          {
            "id": "noir",
            "name": "暗夜鎏金",
            "colors": [
              "#14130F",
              "#C9A45C",
              "#F2EBDC"
            ],
            "file": "poster/palettes/demo-20-serum-noir.webp",
            "thumb": "_thumbs/poster__palettes__demo-20-serum-noir.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/20-diptych.html?demo=serum-diptych&palette=noir"
          }
        ]
      }
    ]
  },
  {
    "id": "21-interlude",
    "no": "21",
    "name": "幕间",
    "en": "Interlude",
    "desc": "居中巨幅刊头与细线引出三段横幕：全出血横幅影像带把产品置于光影中央，纸色衬条托起衬线大标题恰好压在影像带下沿，形成「幕间」的停顿与张力；下方金句、三栏卖点与二维码一气呵成。横向秩序、大留白，最像国际奢侈品牌的季度画册。",
    "tags": [
      "三段横幕",
      "标题压缝",
      "居中刊头",
      "可换主色"
    ],
    "group": "poster",
    "w": 1080,
    "h": 1920,
    "products": [
      {
        "name": "琥珀修护精华液",
        "swatches": [
          {
            "id": "base",
            "name": "墨绿象牙（默认）",
            "colors": [
              "#F5F2EA",
              "#1F4D3B",
              "#171512"
            ],
            "file": "poster/21-interlude.webp",
            "thumb": "_thumbs/poster__21-interlude.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html"
          },
          {
            "id": "rosewood",
            "name": "酒红",
            "colors": [
              "#F5F2EA",
              "#9E2B3E",
              "#171512"
            ],
            "file": "poster/palettes/21-interlude-rosewood.webp",
            "thumb": "_thumbs/poster__palettes__21-interlude-rosewood.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?palette=rosewood"
          },
          {
            "id": "cobalt",
            "name": "克莱因蓝",
            "colors": [
              "#F5F2EA",
              "#1C36D6",
              "#171512"
            ],
            "file": "poster/palettes/21-interlude-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__21-interlude-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?palette=cobalt"
          },
          {
            "id": "ink",
            "name": "墨黑",
            "colors": [
              "#F5F2EA",
              "#161512",
              "#171512"
            ],
            "file": "poster/palettes/21-interlude-ink.webp",
            "thumb": "_thumbs/poster__palettes__21-interlude-ink.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?palette=ink"
          },
          {
            "id": "ochre",
            "name": "赭石金",
            "colors": [
              "#F5F2EA",
              "#B87A2E",
              "#171512"
            ],
            "file": "poster/palettes/21-interlude-ochre.webp",
            "thumb": "_thumbs/poster__palettes__21-interlude-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?palette=ochre"
          },
          {
            "id": "plum",
            "name": "深紫",
            "colors": [
              "#F5F2EA",
              "#5B2359",
              "#171512"
            ],
            "file": "poster/palettes/21-interlude-plum.webp",
            "thumb": "_thumbs/poster__palettes__21-interlude-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?palette=plum"
          }
        ]
      },
      {
        "name": "轻量运动水壶",
        "swatches": [
          {
            "id": "base",
            "name": "墨绿象牙（默认）",
            "colors": [
              "#F5F2EA",
              "#1F4D3B",
              "#171512"
            ],
            "file": "poster/demo-21-bottle.webp",
            "thumb": "_thumbs/poster__demo-21-bottle.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?demo=bottle-interlude"
          },
          {
            "id": "rosewood",
            "name": "酒红",
            "colors": [
              "#F5F2EA",
              "#9E2B3E",
              "#171512"
            ],
            "file": "poster/palettes/demo-21-bottle-rosewood.webp",
            "thumb": "_thumbs/poster__palettes__demo-21-bottle-rosewood.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?demo=bottle-interlude&palette=rosewood"
          },
          {
            "id": "cobalt",
            "name": "克莱因蓝",
            "colors": [
              "#F5F2EA",
              "#1C36D6",
              "#171512"
            ],
            "file": "poster/palettes/demo-21-bottle-cobalt.webp",
            "thumb": "_thumbs/poster__palettes__demo-21-bottle-cobalt.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?demo=bottle-interlude&palette=cobalt"
          },
          {
            "id": "ink",
            "name": "墨黑",
            "colors": [
              "#F5F2EA",
              "#161512",
              "#171512"
            ],
            "file": "poster/palettes/demo-21-bottle-ink.webp",
            "thumb": "_thumbs/poster__palettes__demo-21-bottle-ink.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?demo=bottle-interlude&palette=ink"
          },
          {
            "id": "ochre",
            "name": "赭石金",
            "colors": [
              "#F5F2EA",
              "#B87A2E",
              "#171512"
            ],
            "file": "poster/palettes/demo-21-bottle-ochre.webp",
            "thumb": "_thumbs/poster__palettes__demo-21-bottle-ochre.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?demo=bottle-interlude&palette=ochre"
          },
          {
            "id": "plum",
            "name": "深紫",
            "colors": [
              "#F5F2EA",
              "#5B2359",
              "#171512"
            ],
            "file": "poster/palettes/demo-21-bottle-plum.webp",
            "thumb": "_thumbs/poster__palettes__demo-21-bottle-plum.webp",
            "w": 1080,
            "h": 1920,
            "src": "templates/21-interlude.html?demo=bottle-interlude&palette=plum"
          }
        ]
      }
    ]
  },

];

/** 原生矢量模板 → 画廊条目：配色即「产品」，无二进制资源，缩略图由 SVG 实时渲染 */
const NATIVE_GALLERY: GalleryTemplate[] = VECTOR_TEMPLATES.map(t => ({
    id: t.id,
    no: t.no,
    name: t.name,
    en: t.en,
    desc: t.desc,
    tags: t.tags,
    group: t.group,
    w: t.w,
    h: t.h,
    native: t,
    products: [{
        name: '默认配色',
        swatches: t.palettes.map(pal => ({
            id: pal.id,
            name: pal.name,
            colors: [pal.bg, pal.accent, pal.ink],
            file: '',
            thumb: '',
            w: t.w,
            h: t.h,
            src: null
        }))
    }]
}));

/** 模板库总表：21 款成品海报 + 36 套轻量原生矢量模板 */
export const GALLERY_TEMPLATES: GalleryTemplate[] = [...POSTER_GALLERY, ...NATIVE_GALLERY];

/** 是否为原生矢量模板（预览走 SVG 渲染，导入走模板引擎） */
export function isNativeTemplate(t: GalleryTemplate | undefined): boolean {
    return !!t && !!t.native;
}

export const GALLERY_TOTAL_IMAGES = GALLERY_TEMPLATES.reduce(
    (sum, t) => sum + t.products.reduce((s, p) => s + p.swatches.length, 0), 0
);


/** 各分组的模板数量（工作台分类标签用） */
export function galleryGroupCounts(templates: readonly GalleryTemplate[]): Record<string, number> {
    const out: Record<string, number> = {};
    templates.forEach(t => { out[t.group] = (out[t.group] || 0) + 1; });
    return out;
}

/** 由原图相对路径推导缩略图路径 */
export function thumbFor(file: string): string {
    return '_thumbs/' + file.replace(/\//g, '__').replace(/\.(?:png|webp)$/i, '.webp');
}

/** 资源相对路径 → 可直接加载的 URL（适配 base:'./'） */
export function templateUrl(file: string): string {
    return TEMPLATE_BASE + file;
}

/** 模板 HTML 源码 URL（含配色/产品参数） */
export function templateSrcUrl(src: string): string {
    return TEMPLATE_SRC_BASE + src;
}

/** 按关键词 / 分类 / 收藏过滤模板 */
export function filterGalleryTemplates(
    templates: readonly GalleryTemplate[],
    query: string,
    group: 'all' | TemplateGroup | 'favorites',
    favorites: ReadonlySet<string>
): GalleryTemplate[] {
    const q = query.trim().toLowerCase();
    return templates.filter(t => {
        if (group === 'favorites' && !favorites.has(t.id)) return false;
        if (group !== 'all' && group !== 'favorites' && t.group !== group) return false;
        if (!q) return true;
        const hay = [t.name, t.en, t.desc, t.no, ...t.tags,
            ...t.products.map(p => p.name),
            ...t.products.flatMap(p => p.swatches.map(s => s.name))].join(' ').toLowerCase();
        return hay.includes(q);
    });
}

/**
 * 严格按原图比例计算导入尺寸（绝不拉伸变形）。
 * - percent: value 为百分比（如 50 = 原尺寸一半）
 * - width:   value 为目标宽度，高度按比例推导
 * - height:  value 为目标高度，宽度按比例推导
 * - fitCanvas:  完整放入画布内（取较小的缩放比）
 * - fillCanvas: 铺满画布（取较大的缩放比，可能出血）
 */
export function computeImportSize(
    origW: number, origH: number,
    mode: ScaleMode, value: number,
    canvasW: number, canvasH: number
): ImportSize {
    if (!(origW > 0) || !(origH > 0)) return { w: 1, h: 1, scale: 1 };
    const ratio = origH / origW;
    let w = origW, h = origH, scale = 1;
    if (mode === 'percent') {
        scale = Math.max(0.01, Math.min(10, (Number(value) || 100) / 100));
    } else if (mode === 'width') {
        w = Math.max(1, Number(value) || origW);
        scale = w / origW;
    } else if (mode === 'height') {
        h = Math.max(1, Number(value) || origH);
        scale = h / origH;
        w = h / ratio;
    } else if (mode === 'fitCanvas' || mode === 'fillCanvas') {
        const sw = (canvasW || origW) / origW;
        const sh = (canvasH || origH) / origH;
        scale = mode === 'fitCanvas' ? Math.min(sw, sh) : Math.max(sw, sh);
    }
    w = Math.max(1, Math.round(origW * scale * 100) / 100);
    h = Math.max(1, Math.round(w * ratio * 100) / 100);
    return { w, h, scale };
}

/** 计算导入位置（严格沿用元素自身宽高） */
export function computeImportPosition(
    w: number, h: number, canvasW: number, canvasH: number,
    placement: ImportPlacement, viewportCenter?: { x: number; y: number }
): { x: number; y: number } {
    if (placement === 'topLeft') return { x: 0, y: 0 };
    if (placement === 'viewport' && viewportCenter) {
        return { x: Math.round((viewportCenter.x - w / 2) * 100) / 100,
                 y: Math.round((viewportCenter.y - h / 2) * 100) / 100 };
    }
    return { x: Math.round((canvasW - w) / 2 * 100) / 100,
             y: Math.round((canvasH - h) / 2 * 100) / 100 };
}
