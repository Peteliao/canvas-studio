/*
 * 整体配色注册表 —— layouts.html 的配色切换器与 templates/engine.js 共用
 * 结构：POSTER_PALETTES[模板编号] = [ { id, name, en, swatch:[3色], theme } ]
 *   - 第一项 id 固定为 'base'：模板示例的原配色，theme 为 null，沿用 config 里的 theme；
 *   - 其余每项只覆盖 CSS 变量（paper / ink / muted / line / accent / accentDeep 及模板私有变量），
 *     由 templates/engine.js 在 ?palette=配色id 时合并进 POSTER_CONFIG.theme。
 */
window.POSTER_PALETTES = {
  '00-editorial-panel': [
    { id: 'base', name: '奶油荧光', en: 'Cream & Lime', swatch: ['#F4EFE5', '#C9DC4E', '#1E1B18'], theme: null },
    { id: 'champagne', name: '香槟米金', en: 'Champagne', swatch: ['#F3EDE1', '#C9A45C', '#1F1B15'], theme: {
      paper: '#F3EDE1', ink: '#1F1B15', muted: '#6E6455', line: '#D2C7B3', accent: '#C9A45C', accentDeep: '#96713A'
    } },
    { id: 'sage', name: '鼠尾草绿', en: 'Sage Garden', swatch: ['#ECEFE6', '#2F5D4A', '#17231B'], theme: {
      paper: '#ECEFE6', ink: '#17231B', muted: '#56685C', line: '#C4D2C6', accent: '#9DB98B', accentDeep: '#2F5D4A'
    } },
    { id: 'midnight', name: '午夜墨金', en: 'Midnight Gold', swatch: ['#14130F', '#C9A45C', '#F2EBDC'], theme: {
      paper: '#14130F', ink: '#F2EBDC', muted: 'rgba(242,235,220,.62)', line: 'rgba(242,235,220,.2)', accent: '#C9A45C', accentDeep: '#D9B877'
    } },
    { id: 'cobalt', name: '钴蓝纸白', en: 'Cobalt Paper', swatch: ['#EDF0F7','#2B4FD6','#111B33'], theme: {
      paper: '#EDF0F7', ink: '#111B33', muted: '#5A6780', line: '#CBD4E5', accent: '#2B4FD6', accentDeep: '#1B3AA8'
    } },
    { id: 'terracotta', name: '赤陶暖砂', en: 'Terracotta', swatch: ['#F5ECE3','#C25A3A','#2C1B15'], theme: {
      paper: '#F5ECE3', ink: '#2C1B15', muted: '#7D6357', line: '#E3D1C2', accent: '#C25A3A', accentDeep: '#964125'
    } }
  ],

  '01-cover': [
    { id: 'base', name: '暗夜荧光', en: 'Neon Night', swatch: ['#12110E', '#C9DC4E', '#FFFDF8'], theme: null },
    { id: 'gold', name: '黑金夜色', en: 'Black & Gold', swatch: ['#100E0B', '#E3B873', '#F6EFE3'], theme: {
      night: '#100E0B', accent: '#E3B873', accentDeep: '#E3B873', on: '#F6EFE3'
    } },
    { id: 'wine', name: '酒红夜色', en: 'Wine Night', swatch: ['#190A0D', '#E8A798', '#F7EDE2'], theme: {
      night: '#190A0D', accent: '#E8A798', accentDeep: '#E8A798', on: '#F7EDE2'
    } },
    { id: 'navy', name: '午夜蓝调', en: 'Midnight Blue', swatch: ['#0A1020', '#A9C1E8', '#F0F2F6'], theme: {
      night: '#0A1020', accent: '#A9C1E8', accentDeep: '#A9C1E8', on: '#F0F2F6'
    } },
    { id: 'forest', name: '墨绿夜色', en: 'Forest Night', swatch: ['#091812','#B6E3A8','#F0F5EC'], theme: {
      night: '#091812', accent: '#B6E3A8', accentDeep: '#B6E3A8', on: '#F0F5EC'
    } },
    { id: 'plum', name: '紫霞夜色', en: 'Plum Night', swatch: ['#180C1C','#E7B8DB','#F8EEF6'], theme: {
      night: '#180C1C', accent: '#E7B8DB', accentDeep: '#E7B8DB', on: '#F8EEF6'
    } }
  ],

  '02-split': [
    { id: 'base', name: '奶油荧光', en: 'Cream & Lime', swatch: ['#F4EFE5', '#C9DC4E', '#1E1B18'], theme: null },
    { id: 'champagne', name: '香槟米金', en: 'Champagne', swatch: ['#F3EDE1', '#C9A45C', '#1F1B15'], theme: {
      paper: '#F3EDE1', ink: '#1F1B15', muted: '#6E6455', line: '#D2C7B3', accent: '#C9A45C', accentDeep: '#96713A'
    } },
    { id: 'sage', name: '鼠尾草绿', en: 'Sage Garden', swatch: ['#ECEFE6', '#2F5D4A', '#17231B'], theme: {
      paper: '#ECEFE6', ink: '#17231B', muted: '#56685C', line: '#C4D2C6', accent: '#A3BE8C', accentDeep: '#2F5D4A'
    } },
    { id: 'blush', name: '干玫瑰', en: 'Dusty Rose', swatch: ['#F5E9E4', '#B4685C', '#2A1B18'], theme: {
      paper: '#F5E9E4', ink: '#2A1B18', muted: '#7A615B', line: '#E0CCC5', accent: '#D98E80', accentDeep: '#9E4F43'
    } },
    { id: 'cobalt', name: '钴蓝纸白', en: 'Cobalt Paper', swatch: ['#EDF1F8','#2B4FD6','#101B33'], theme: {
      paper: '#EDF1F8', ink: '#101B33', muted: '#5A667E', line: '#CBD5E8', accent: '#2B4FD6', accentDeep: '#1B3AA8'
    } },
    { id: 'slate', name: '石板灰蓝', en: 'Slate Blue', swatch: ['#ECEFF1','#4A667A','#1A2229'], theme: {
      paper: '#ECEFF1', ink: '#1A2229', muted: '#5E6B75', line: '#CFD7DD', accent: '#4A667A', accentDeep: '#334B5C'
    } }
  ],

  '03-grid': [
    { id: 'base', name: '荧光青柠', en: 'Neon Lime', swatch: ['#F4EFE5', '#C9DC4E', '#1E1B18'], theme: null },
    { id: 'sky', name: '晴空蓝', en: 'Sky Blue', swatch: ['#EDF2F8', '#8FB8F5', '#0E1B33'], theme: {
      paper: '#EDF2F8', ink: '#0E1B33', muted: '#56637A', line: '#C9D4E2', accent: '#8FB8F5', accentDeep: '#1D4ED8'
    } },
    { id: 'coral', name: '珊瑚橘', en: 'Coral Pop', swatch: ['#FBF0EA', '#FF8A65', '#24110B'], theme: {
      paper: '#FBF0EA', ink: '#24110B', muted: '#7A5A4E', line: '#EAD5CA', accent: '#FF8A65', accentDeep: '#C2410C'
    } },
    { id: 'butter', name: '奶油黄', en: 'Butter Yellow', swatch: ['#FBF6E3', '#F4D35E', '#1F1A0A'], theme: {
      paper: '#FBF6E3', ink: '#1F1A0A', muted: '#6F6650', line: '#E6DDBF', accent: '#F4D35E', accentDeep: '#A16207'
    } },
    { id: 'mint', name: '薄荷青', en: 'Mint Fresh', swatch: ['#E9F5F0','#3DBF9A','#0E2B24'], theme: {
      paper: '#E9F5F0', ink: '#0E2B24', muted: '#55776C', line: '#C4E0D5', accent: '#3DBF9A', accentDeep: '#1E8A6B'
    } },
    { id: 'lavender', name: '丁香紫', en: 'Lilac Mist', swatch: ['#F2EEF8','#9B7BE0','#221736'], theme: {
      paper: '#F2EEF8', ink: '#221736', muted: '#6C5E85', line: '#D9CFE9', accent: '#9B7BE0', accentDeep: '#6E4FBA'
    } }
  ],

  '04-arch': [
    { id: 'base', name: '奶油荧光', en: 'Cream & Lime', swatch: ['#F4EFE5', '#C9DC4E', '#1E1B18'], theme: null },
    { id: 'champagne', name: '香槟米金', en: 'Champagne', swatch: ['#F3EDE1', '#C9A45C', '#1F1B15'], theme: {
      paper: '#F3EDE1', ink: '#1F1B15', muted: '#6E6455', line: '#D2C7B3', accent: '#C9A45C', accentDeep: '#96713A'
    } },
    { id: 'sage', name: '鼠尾草绿', en: 'Sage Garden', swatch: ['#ECEFE6', '#2F5D4A', '#17231B'], theme: {
      paper: '#ECEFE6', ink: '#17231B', muted: '#56685C', line: '#C4D2C6', accent: '#A3BE8C', accentDeep: '#2F5D4A'
    } },
    { id: 'blush', name: '干玫瑰', en: 'Dusty Rose', swatch: ['#F5E9E4', '#B4685C', '#2A1B18'], theme: {
      paper: '#F5E9E4', ink: '#2A1B18', muted: '#7A615B', line: '#E0CCC5', accent: '#D98E80', accentDeep: '#9E4F43'
    } },
    { id: 'cobalt', name: '钴蓝纸白', en: 'Cobalt Paper', swatch: ['#EDF1F8','#2B4FD6','#101B33'], theme: {
      paper: '#EDF1F8', ink: '#101B33', muted: '#5A667E', line: '#CBD5E8', accent: '#2B4FD6', accentDeep: '#1B3AA8'
    } },
    { id: 'butter', name: '奶油黄', en: 'Butter Cream', swatch: ['#FBF6E3','#E2B93C','#1F1A0A'], theme: {
      paper: '#FBF6E3', ink: '#1F1A0A', muted: '#6F6650', line: '#E6DDBF', accent: '#E2B93C', accentDeep: '#A88216'
    } }
  ],


  '06-atelier': [
    { id: 'base', name: '奶油黄铜', en: 'Cream & Brass', swatch: ['#F1EBDD', '#C9A45C', '#1F1B15'], theme: null },
    { id: 'forest', name: '松墨金', en: 'Pine & Brass', swatch: ['#E9EFE6', '#1F4D3B', '#14241C'], theme: {
      paper: '#E9EFE6', ink: '#14241C', muted: '#56685C', line: '#C4D2C6', accent: '#1F4D3B', accentDeep: '#1F4D3B'
    } },
    { id: 'rose', name: '干玫瑰', en: 'Dusty Rose', swatch: ['#F5E9E4', '#B4685C', '#2A1B18'], theme: {
      paper: '#F5E9E4', ink: '#2A1B18', muted: '#7A615B', line: '#E0CCC5', accent: '#B4685C', accentDeep: '#8E4B41'
    } },
    { id: 'midnight', name: '午夜墨金', en: 'Midnight Gold', swatch: ['#14130F', '#C9A45C', '#F2EBDC'], theme: {
      paper: '#14130F', ink: '#F2EBDC', muted: 'rgba(242,235,220,.62)', line: 'rgba(242,235,220,.2)', accent: '#C9A45C', accentDeep: '#D9B877'
    } },
    { id: 'cobalt', name: '靛蓝纸白', en: 'Cobalt Paper', swatch: ['#EDF1F8','#2B4FD6','#101B33'], theme: {
      paper: '#EDF1F8', ink: '#101B33', muted: '#5A667E', line: '#CBD5E8', accent: '#2B4FD6', accentDeep: '#1B3AA8'
    } },
    { id: 'amber', name: '奶油琥珀', en: 'Amber Cream', swatch: ['#FBF5E3','#C89B2C','#241B0A'], theme: {
      paper: '#FBF5E3', ink: '#241B0A', muted: '#73664D', line: '#E8DCBE', accent: '#C89B2C', accentDeep: '#967016'
    } }
  ],

  '07-monument': [
    { id: 'base', name: '墨黑荧光', en: 'Black & Neon', swatch: ['#171612', '#C9DC4E', '#F2EDE2'], theme: null },
    { id: 'cobalt', name: '钴蓝明黄', en: 'Cobalt & Yellow', swatch: ['#13296E', '#F2C94C', '#F2EDE2'], theme: {
      paper: '#F2EDE2', ink: '#1C1A17', muted: '#6E675C', line: '#CFC7B8', block: '#13296E', 'on-block': '#F5F1E4',
      accent: '#F2C94C', accentDeep: '#1D3A8C'
    } },
    { id: 'wine', name: '酒红香槟', en: 'Burgundy & Gold', swatch: ['#3B0F1A', '#E3B873', '#F2EDE2'], theme: {
      paper: '#F2EDE2', ink: '#1C1A17', muted: '#6E675C', line: '#CFC7B8', block: '#3B0F1A', 'on-block': '#F6EEE1',
      accent: '#E3B873', accentDeep: '#8F6A2E'
    } },
    { id: 'pine', name: '松绿金', en: 'Pine & Brass', swatch: ['#123128', '#D8B77A', '#F2EDE2'], theme: {
      paper: '#F2EDE2', ink: '#1C1A17', muted: '#6E675C', line: '#CFC7B8', block: '#123128', 'on-block': '#F1EDE0',
      accent: '#D8B77A', accentDeep: '#8A6A34'
    } },
    { id: 'plum', name: '深紫香槟', en: 'Plum & Champagne', swatch: ['#3A1338','#E3B873','#F7EDF5'], theme: {
      paper: '#F2EDE2', ink: '#1C1A17', muted: '#6E675C', line: '#CFC7B8', block: '#3A1338', 'on-block': '#F7EDF5', accent: '#E3B873', accentDeep: '#8F4E87'
    } },
    { id: 'terracotta', name: '赤陶奶油', en: 'Terracotta Cream', swatch: ['#8C3521','#EAC489','#FAF0E8'], theme: {
      paper: '#F2EDE2', ink: '#1C1A17', muted: '#6E675C', line: '#CFC7B8', block: '#8C3521', 'on-block': '#FAF0E8', accent: '#EAC489', accentDeep: '#A6442B'
    } }
  ],

  '08-maison': [
    { id: 'base', name: '墨绿香槟', en: 'Emerald & Gold', swatch: ['#12231D', '#D6B77E', '#F3EDE0'], theme: null },
    { id: 'burgundy', name: '酒红香槟', en: 'Bordeaux & Gold', swatch: ['#2A0E16', '#D9B77E', '#F5EBDD'], theme: {
      paper: '#2A0E16', ink: '#F5EBDD', muted: 'rgba(245,235,221,.62)', line: 'rgba(214,183,126,.3)',
      accent: '#D9B77E', accentDeep: '#D9B77E',
      'bg-hi': '#3D1622', 'bg-mid': '#2A0E16', 'bg-lo': '#17070C'
    } },
    { id: 'navy', name: '午夜蓝金', en: 'Navy & Gold', swatch: ['#0E1A2C', '#D4B483', '#F1EEE4'], theme: {
      paper: '#0E1A2C', ink: '#F1EEE4', muted: 'rgba(241,238,228,.62)', line: 'rgba(212,180,131,.3)',
      accent: '#D4B483', accentDeep: '#D4B483',
      'bg-hi': '#1A2C47', 'bg-mid': '#0E1A2C', 'bg-lo': '#070F1B'
    } },
    { id: 'ivory', name: '象牙金', en: 'Ivory & Gold', swatch: ['#F3EDE1', '#A67C3D', '#1E2A24'], theme: {
      paper: '#F3EDE1', ink: '#1E2A24', muted: 'rgba(30,42,36,.6)', line: 'rgba(160,120,60,.32)',
      accent: '#A67C3D', accentDeep: '#A67C3D',
      'bg-hi': '#FBF7EE', 'bg-mid': '#F3EDE1', 'bg-lo': '#E7DDCB'
    } },
    { id: 'plum', name: '深紫鎏金', en: 'Plum & Gold', swatch: ['#1E0F22','#D9B77E','#F5EBF3'], theme: {
      paper: '#1E0F22', ink: '#F5EBF3', muted: 'rgba(245,235,243,.62)', line: 'rgba(214,183,126,.3)', accent: '#D9B77E', accentDeep: '#D9B77E', 'bg-hi': '#31183A', 'bg-mid': '#1E0F22', 'bg-lo': '#100712'
    } },
    { id: 'bronze', name: '古铜咖', en: 'Bronze Cafe', swatch: ['#1C140D','#D4A468','#F5EBDE'], theme: {
      paper: '#1C140D', ink: '#F5EBDE', muted: 'rgba(245,235,222,.62)', line: 'rgba(212,164,108,.3)', accent: '#D4A468', accentDeep: '#D4A468', 'bg-hi': '#2E2116', 'bg-mid': '#1C140D', 'bg-lo': '#100A06'
    } }
  ],

  '09-orient': [
    { id: 'base', name: '朱砂宣纸', en: 'Vermilion', swatch: ['#F2ECDF', '#B4462C', '#1F1B15'], theme: null },
    { id: 'indigo', name: '靛青宣纸', en: 'Indigo', swatch: ['#EDF1F4', '#2C4E7A', '#14202C'], theme: {
      paper: '#EDF1F4', ink: '#14202C', muted: '#566470', line: '#C9D4DC', accent: '#2C4E7A', accentDeep: '#223D61'
    } },
    { id: 'pine', name: '松烟青', en: 'Pine Ink', swatch: ['#ECEFE4', '#2F5D4A', '#16221A'], theme: {
      paper: '#ECEFE4', ink: '#16221A', muted: '#586659', line: '#C7D1C2', accent: '#2F5D4A', accentDeep: '#244838'
    } },
    { id: 'inkgold', name: '乌金墨纸', en: 'Ink & Gold', swatch: ['#13120F', '#C9A45C', '#F2EBDC'], theme: {
      paper: '#13120F', ink: '#F2EBDC', muted: 'rgba(242,235,220,.58)', line: 'rgba(242,235,220,.2)', accent: '#C9A45C', accentDeep: '#D9B877'
    } },
    { id: 'ochre', name: '赭石宣纸', en: 'Ochre Rice', swatch: ['#F4EDE0','#B87A2E','#2A1E12'], theme: {
      paper: '#F4EDE0', ink: '#2A1E12', muted: '#756655', line: '#DFD2BE', accent: '#B87A2E', accentDeep: '#8F5A1C'
    } },
    { id: 'plum', name: '胭脂墨纸', en: 'Rouge Ink', swatch: ['#171014','#C25C74','#F4EBEC'], theme: {
      paper: '#171014', ink: '#F4EBEC', muted: 'rgba(244,235,236,.58)', line: 'rgba(244,235,236,.2)', accent: '#C25C74', accentDeep: '#DB8A9D'
    } }
  ],

  '10-cinematic': [
    { id: 'base', name: '黑金', en: 'Black & Gold', swatch: ['#0F0E0C', '#E3B873', '#F5EFE3'], theme: null },
    { id: 'silver', name: '银幕黑白', en: 'Silver Screen', swatch: ['#0C0C0D', '#C9CDD2', '#F4EFE6'], theme: {
      paper: '#0C0C0D', ink: '#F4EFE6', muted: 'rgba(244,239,230,.6)', line: 'rgba(244,239,230,.2)', accent: '#C9CDD2', accentDeep: '#C9CDD2'
    } },
    { id: 'wine', name: '酒红剧场', en: 'Wine Theatre', swatch: ['#170B0E', '#E6B98B', '#F6EDE2'], theme: {
      paper: '#170B0E', ink: '#F6EDE2', muted: 'rgba(246,237,226,.6)', line: 'rgba(246,237,226,.2)', accent: '#E6B98B', accentDeep: '#E6B98B'
    } },
    { id: 'navy', name: '午夜蓝调', en: 'Midnight Blue', swatch: ['#0A1020', '#A9C1E8', '#F0F2F6'], theme: {
      paper: '#0A1020', ink: '#F0F2F6', muted: 'rgba(240,242,246,.6)', line: 'rgba(240,242,246,.2)', accent: '#A9C1E8', accentDeep: '#A9C1E8'
    } },
    { id: 'emerald', name: '祖母绿剧场', en: 'Emerald Theatre', swatch: ['#091713','#9FD3B4','#EEF4EE'], theme: {
      paper: '#091713', ink: '#EEF4EE', muted: 'rgba(238,244,238,.6)', line: 'rgba(238,244,238,.2)', accent: '#9FD3B4', accentDeep: '#9FD3B4'
    } },
    { id: 'bronze', name: '古铜剧场', en: 'Bronze Theatre', swatch: ['#16100A','#D4A46C','#F6EDE0'], theme: {
      paper: '#16100A', ink: '#F6EDE0', muted: 'rgba(246,237,224,.6)', line: 'rgba(246,237,224,.2)', accent: '#D4A46C', accentDeep: '#D4A46C'
    } }
  ],

  '11-supertype': [
    { id: 'base', name: '荧光绿', en: 'Neon Lime', swatch: ['#C9DC4E', '#1B1A16', '#F7F2E4'], theme: null },
    { id: 'electric', name: '电光蓝', en: 'Electric Blue', swatch: ['#2F5BFF', '#F5F2E6', '#0B1440'], theme: {
      paper: '#2F5BFF', ink: '#F5F2E6', muted: 'rgba(245,242,230,.82)', line: 'rgba(245,242,230,.42)', accent: '#F5F2E6', accentDeep: '#F5F2E6'
    } },
    { id: 'coral', name: '珊瑚橘', en: 'Coral Pop', swatch: ['#FF6B4A', '#1C0F0A', '#FFD9CF'], theme: {
      paper: '#FF6B4A', ink: '#1C0F0A', muted: 'rgba(28,15,10,.74)', line: 'rgba(28,15,10,.34)', accent: '#1C0F0A', accentDeep: '#1C0F0A'
    } },
    { id: 'butter', name: '奶油黄', en: 'Butter Yellow', swatch: ['#F4D64E', '#1A1608', '#FFF4C2'], theme: {
      paper: '#F4D64E', ink: '#1A1608', muted: 'rgba(26,22,8,.72)', line: 'rgba(26,22,8,.32)', accent: '#1A1608', accentDeep: '#1A1608'
    } },
    { id: 'magenta', name: '品红', en: 'Magenta', swatch: ['#E62E8A','#FFF2F8','#FFF2F8'], theme: {
      paper: '#E62E8A', ink: '#FFF2F8', muted: 'rgba(255,242,248,.84)', line: 'rgba(255,242,248,.44)', accent: '#FFF2F8', accentDeep: '#FFF2F8'
    } },
    { id: 'mint', name: '薄荷绿', en: 'Mint Pop', swatch: ['#3ED9A4','#0B2620','#0B2620'], theme: {
      paper: '#3ED9A4', ink: '#0B2620', muted: 'rgba(11,38,32,.76)', line: 'rgba(11,38,32,.36)', accent: '#0B2620', accentDeep: '#0B2620'
    } }
  ],

  '12-grand-cover': [
    { id: 'base', name: '象牙黄铜', en: 'Ivory & Brass', swatch: ['#F4F0E7', '#B8893F', '#15140F'], theme: null },
    { id: 'midnight', name: '午夜蓝金', en: 'Midnight Gold', swatch: ['#0F1A2C', '#C9A45C', '#F2EEE2'], theme: {
      paper: '#0F1A2C', ink: '#F2EEE2', muted: 'rgba(242,238,226,.62)', line: 'rgba(242,238,226,.22)', accent: '#C9A45C', accentDeep: '#C9A45C'
    } },
    { id: 'cobalt', name: '钴蓝纸白', en: 'Cobalt & Paper', swatch: ['#F2F0EA', '#1D3FD6', '#10131C'], theme: {
      paper: '#F2F0EA', ink: '#10131C', muted: '#5E6472', line: 'rgba(16,19,28,.2)', accent: '#1D3FD6', accentDeep: '#1630A8'
    } },
    { id: 'rose', name: '胭脂玫瑰', en: 'Rosewood', swatch: ['#F6ECE9', '#9E2B3E', '#2A1418'], theme: {
      paper: '#F6ECE9', ink: '#2A1418', muted: '#7C5E63', line: 'rgba(42,20,24,.18)', accent: '#9E2B3E', accentDeep: '#7E1F30'
    } },
    { id: 'emerald', name: '墨绿金', en: 'Emerald & Gold', swatch: ['#0D1C18','#D6B77E','#F2EEE2'], theme: {
      paper: '#0D1C18', ink: '#F2EEE2', muted: 'rgba(242,238,226,.62)', line: 'rgba(242,238,226,.22)', accent: '#D6B77E', accentDeep: '#D6B77E'
    } },
    { id: 'charcoal', name: '炭灰银', en: 'Charcoal Silver', swatch: ['#161616','#C4C8CE','#F2F1EC'], theme: {
      paper: '#161616', ink: '#F2F1EC', muted: 'rgba(242,241,236,.62)', line: 'rgba(242,241,236,.22)', accent: '#C4C8CE', accentDeep: '#C4C8CE'
    } }
  ],

  '13-swiss-bold': [
    { id: 'base', name: '朱红', en: 'Vermilion', swatch: ['#DE3B2A', '#F7F2E4', '#2A0B07'], theme: null },
    { id: 'cobalt', name: '克莱因蓝', en: 'Klein Blue', swatch: ['#1C36D6', '#F5F1E4', '#0B0D1A'], theme: {
      paper: '#1C36D6', ink: '#F5F1E4', muted: 'rgba(245,241,228,.76)', line: 'rgba(245,241,228,.4)', accent: '#F5F1E4', accentDeep: '#F5F1E4', slab: '#0B0D1A'
    } },
    { id: 'noir', name: '墨黑金', en: 'Ink & Gold', swatch: ['#111110', '#C8A566', '#F4F0E4'], theme: {
      paper: '#111110', ink: '#F4F0E4', muted: 'rgba(244,240,228,.72)', line: 'rgba(244,240,228,.34)', accent: '#F4F0E4', accentDeep: '#F4F0E4', slab: '#C8A566'
    } },
    { id: 'saffron', name: '藏红花', en: 'Saffron', swatch: ['#F2B705', '#1A1405', '#3A2E08'], theme: {
      paper: '#F2B705', ink: '#1A1405', muted: 'rgba(26,20,5,.74)', line: 'rgba(26,20,5,.36)', accent: '#1A1405', accentDeep: '#1A1405', slab: '#1A1405'
    } },
    { id: 'forest', name: '森林绿', en: 'Forest Green', swatch: ['#0F5138', '#F4F1E2', '#06251A'], theme: {
      paper: '#0F5138', ink: '#F4F1E2', muted: 'rgba(244,241,226,.78)', line: 'rgba(244,241,226,.38)', accent: '#F4F1E2', accentDeep: '#F4F1E2', slab: '#06251A'
    } },
    { id: 'magenta', name: '品红宣言', en: 'Magenta Manifesto', swatch: ['#D91E6F','#FFF4F8','#160A14'], theme: {
      paper: '#D91E6F', ink: '#FFF4F8', muted: 'rgba(255,244,248,.78)', line: 'rgba(255,244,248,.38)', accent: '#FFF4F8', accentDeep: '#FFF4F8', slab: '#160A14'
    } },
    { id: 'sky', name: '天蓝宣言', en: 'Sky Manifesto', swatch: ['#0FA3D8','#F4FBFF','#062230'], theme: {
      paper: '#0FA3D8', ink: '#F4FBFF', muted: 'rgba(244,251,255,.8)', line: 'rgba(244,251,255,.4)', accent: '#F4FBFF', accentDeep: '#F4FBFF', slab: '#062230'
    } }
  ],

  '14-less': [
    { id: 'base', name: '奶油橄榄', en: 'Cream & Olive', swatch: ['#F6F5EE', '#6C7A39', '#15140F'], theme: null },
    { id: 'caramel', name: '奶油焦糖', en: 'Caramel Cream', swatch: ['#F7F4ED', '#A9764A', '#17150F'], theme: {
      paper: '#F7F4ED', ink: '#17150F', muted: '#8C8576', line: 'rgba(23,21,15,.14)', accent: '#A9764A', accentDeep: '#8E5F38'
    } },
    { id: 'mist', name: '雾霭蓝', en: 'Mist Blue', swatch: ['#EFF2F4', '#3E6A8E', '#16202A'], theme: {
      paper: '#EFF2F4', ink: '#16202A', muted: '#6C7A86', line: 'rgba(22,32,42,.14)', accent: '#3E6A8E', accentDeep: '#2F5473'
    } },
    { id: 'noir', name: '墨黑金', en: 'Noir & Gold', swatch: ['#0E0E0D', '#C8A566', '#F3EEE3'], theme: {
      paper: '#0E0E0D', ink: '#F3EEE3', muted: 'rgba(243,238,227,.55)', line: 'rgba(243,238,227,.18)', accent: '#C8A566', accentDeep: '#C8A566'
    } },
    { id: 'rose', name: '干玫瑰', en: 'Dusty Rose', swatch: ['#F7ECE8', '#B4685C', '#2A1B18'], theme: {
      paper: '#F7ECE8', ink: '#2A1B18', muted: '#7A615B', line: 'rgba(42,27,24,.14)', accent: '#B4685C', accentDeep: '#8E4B41'
    } },
    { id: 'charcoal', name: '炭灰', en: 'Charcoal', swatch: ['#ECECE8','#4A4A45','#181816'], theme: {
      paper: '#ECECE8', ink: '#181816', muted: '#6B6B64', line: 'rgba(24,24,22,.14)', accent: '#4A4A45', accentDeep: '#4A4A45'
    } },
    { id: 'cobalt', name: '靛蓝纸白', en: 'Cobalt Paper', swatch: ['#EDF1F8','#2B4FD6','#111C33'], theme: {
      paper: '#EDF1F8', ink: '#111C33', muted: '#5A667E', line: 'rgba(17,28,51,.14)', accent: '#2B4FD6', accentDeep: '#1B3AA8'
    } }
  ],

  '15-noir': [
    { id: 'base', name: '曜石黑金', en: 'Black & Gold', swatch: ['#0A0A09', '#C8A566', '#F3EEE2'], theme: null },
    { id: 'emerald', name: '墨绿金', en: 'Emerald & Gold', swatch: ['#0C1A15', '#D6B77E', '#F1EDE0'], theme: {
      paper: '#0C1A15', ink: '#F1EDE0', muted: 'rgba(241,237,224,.55)', line: 'rgba(214,183,126,.42)', accent: '#D6B77E', accentDeep: '#D6B77E'
    } },
    { id: 'burgundy', name: '酒红金', en: 'Bordeaux & Gold', swatch: ['#1A0A0E', '#D9B48A', '#F4ECE0'], theme: {
      paper: '#1A0A0E', ink: '#F4ECE0', muted: 'rgba(244,236,224,.55)', line: 'rgba(217,180,138,.42)', accent: '#D9B48A', accentDeep: '#D9B48A'
    } },
    { id: 'midnight', name: '午夜蓝银', en: 'Midnight Silver', swatch: ['#0A101C', '#C3CCD9', '#F0F1F4'], theme: {
      paper: '#0A101C', ink: '#F0F1F4', muted: 'rgba(240,241,244,.55)', line: 'rgba(195,204,217,.4)', accent: '#C3CCD9', accentDeep: '#C3CCD9'
    } },
    { id: 'plum', name: '深紫鎏金', en: 'Plum & Gold', swatch: ['#190E1E','#D9B88A','#F4ECF2'], theme: {
      paper: '#190E1E', ink: '#F4ECF2', muted: 'rgba(244,236,242,.55)', line: 'rgba(217,184,138,.42)', accent: '#D9B88A', accentDeep: '#D9B88A'
    } },
    { id: 'bronze', name: '古铜鎏金', en: 'Bronze & Gold', swatch: ['#1A110A','#D29E63','#F5EBDD'], theme: {
      paper: '#1A110A', ink: '#F5EBDD', muted: 'rgba(245,235,221,.55)', line: 'rgba(210,158,99,.44)', accent: '#D29E63', accentDeep: '#D29E63'
    } }
  ],

  '16-construct': [
    { id: 'base', name: '克莱因蓝', en: 'Klein Blue', swatch: ['#F2EDE3','#1C36D6','#F5F1E4'], theme: null },
    { id: 'vermilion', name: '朱红构成', en: 'Vermilion', swatch: ['#F2EDE3','#DE3B2A','#FFF6EE'], theme: {
      accent: '#DE3B2A', accentDeep: '#B02B1D', 'on-block': '#FFF6EE'
    } },
    { id: 'emerald', name: '松绿构成', en: 'Emerald', swatch: ['#F2EDE3','#0F5138','#F2F0E2'], theme: {
      accent: '#0F5138', accentDeep: '#0A3B28', 'on-block': '#F2F0E2'
    } },
    { id: 'saffron', name: '藏红花', en: 'Saffron', swatch: ['#F2EDE3','#E5A91C','#1C1606'], theme: {
      accent: '#E5A91C', accentDeep: '#B8840E', 'on-block': '#1C1606'
    } },
    { id: 'ink', name: '墨黑构成', en: 'Ink Black', swatch: ['#F2EDE3','#161512','#F5F1E4'], theme: {
      accent: '#161512', accentDeep: '#000000', 'on-block': '#F5F1E4'
    } },
    { id: 'plum', name: '深紫构成', en: 'Deep Plum', swatch: ['#F2EDE3','#5B2359','#F7EEF4'], theme: {
      accent: '#5B2359', accentDeep: '#3E173D', 'on-block': '#F7EEF4'
    } }
  ],

  '17-vertical': [
    { id: 'base', name: '朱砂宣纸', en: 'Vermilion', swatch: ['#F5F1E8','#B4462C','#F7F2E6'], theme: null },
    { id: 'cobalt', name: '靛蓝竖栏', en: 'Cobalt', swatch: ['#F5F1E8','#1C36D6','#F5F2E6'], theme: {
      accent: '#1C36D6', accentDeep: '#1630A8', 'on-block': '#F5F2E6'
    } },
    { id: 'emerald', name: '松烟青', en: 'Pine Ink', swatch: ['#F5F1E8','#1F5D4A','#F2F0E2'], theme: {
      accent: '#1F5D4A', accentDeep: '#164636', 'on-block': '#F2F0E2'
    } },
    { id: 'noir', name: '乌金墨', en: 'Ink Black', swatch: ['#F5F1E8','#181715','#F5F1E4'], theme: {
      accent: '#181715', accentDeep: '#000000', 'on-block': '#F5F1E4'
    } },
    { id: 'ochre', name: '赭石金', en: 'Ochre', swatch: ['#F5F1E8','#B87A2E','#FBF5E8'], theme: {
      accent: '#B87A2E', accentDeep: '#8E5A1C', 'on-block': '#FBF5E8'
    } },
    { id: 'plum', name: '胭脂紫', en: 'Rouge Plum', swatch: ['#F5F1E8','#7A2448','#F8EEF2'], theme: {
      accent: '#7A2448', accentDeep: '#5A1935', 'on-block': '#F8EEF2'
    } }
  ],

  '18-montage': [
    { id: 'base', name: '赤陶赭红', en: 'Terracotta', swatch: ['#F2EDE3','#8F3420','#171512'], theme: null },
    { id: 'cobalt', name: '克莱因蓝', en: 'Klein Blue', swatch: ['#F2EDE3','#1C36D6','#F5F1E4'], theme: {
      accent: '#1C36D6', accentDeep: '#1630A8', 'on-block': '#F5F1E4'
    } },
    { id: 'emerald', name: '墨绿', en: 'Emerald', swatch: ['#F2EDE3','#0F5138','#F2F0E2'], theme: {
      accent: '#0F5138', accentDeep: '#0A3B28', 'on-block': '#F2F0E2'
    } },
    { id: 'noir', name: '墨黑', en: 'Ink Black', swatch: ['#F2EDE3','#161512','#F5F1E4'], theme: {
      accent: '#161512', accentDeep: '#000000', 'on-block': '#F5F1E4'
    } },
    { id: 'plum', name: '深紫', en: 'Deep Plum', swatch: ['#F2EDE3','#5B2359','#F7EEF4'], theme: {
      accent: '#5B2359', accentDeep: '#3E173D', 'on-block': '#F7EEF4'
    } },
    { id: 'saffron', name: '藏红花', en: 'Saffron', swatch: ['#F2EDE3','#E5A91C','#1C1606'], theme: {
      accent: '#E5A91C', accentDeep: '#B8840E', 'on-block': '#1C1606'
    } }
  ],

  '19-film': [
    { id: 'base', name: '荧光绿', en: 'Neon Lime', swatch: ['#F1ECE2','#C9DC4E','#7F8F1E'], theme: null },
    { id: 'vermilion', name: '朱红', en: 'Vermilion', swatch: ['#F4EFE6','#DE3B2A','#A82A1C'], theme: {
      paper: '#F4EFE6', ink: '#1A1412', muted: '#6E615A', line: '#D8CFC4', accent: '#DE3B2A', accentDeep: '#A82A1C'
    } },
    { id: 'cobalt', name: '钴蓝', en: 'Cobalt', swatch: ['#EEF1F8','#3B6FE8','#1C36D6'], theme: {
      paper: '#EEF1F8', ink: '#0E1B33', muted: '#5A667E', line: '#C9D4E8', accent: '#3B6FE8', accentDeep: '#1C36D6'
    } },
    { id: 'emerald', name: '松绿', en: 'Emerald', swatch: ['#ECF3EE','#4EC29A','#1F6E52'], theme: {
      paper: '#ECF3EE', ink: '#0E2A22', muted: '#55776C', line: '#C4DDD2', accent: '#4EC29A', accentDeep: '#1F6E52'
    } },
    { id: 'ochre', name: '赭石', en: 'Ochre', swatch: ['#F6EFE2','#E0A24A','#9A6218'], theme: {
      paper: '#F6EFE2', ink: '#261A0E', muted: '#786A56', line: '#E0D2BE', accent: '#E0A24A', accentDeep: '#9A6218'
    } },
    { id: 'plum', name: '胭脂紫', en: 'Rouge Plum', swatch: ['#F6ECF0','#D9648C','#9E2B56'], theme: {
      paper: '#F6ECF0', ink: '#2A121C', muted: '#7A5E69', line: '#E3CFD7', accent: '#D9648C', accentDeep: '#9E2B56'
    } }
  ],

  '20-diptych': [
    { id: 'base', name: '酒红象牙', en: 'Rosewood & Ivory', swatch: ['#F3EFE6','#9E2B3E','#1A1814'], theme: null },
    { id: 'cobalt', name: '克莱因蓝', en: 'Klein Blue', swatch: ['#F3EFE6','#1C36D6','#F5F1E4'], theme: {
      accent: '#1C36D6', accentDeep: '#1630A8', 'on-block': '#F5F1E4'
    } },
    { id: 'forest', name: '墨绿', en: 'Emerald', swatch: ['#F3EFE6','#1F4D3B','#F2F0E2'], theme: {
      accent: '#1F4D3B', accentDeep: '#163A2B', 'on-block': '#F2F0E2'
    } },
    { id: 'ink', name: '墨黑', en: 'Ink Black', swatch: ['#F3EFE6','#161512','#F5F1E4'], theme: {
      accent: '#161512', accentDeep: '#000000', 'on-block': '#F5F1E4'
    } },
    { id: 'ochre', name: '赭石金', en: 'Ochre', swatch: ['#F3EFE6','#B87A2E','#FBF5E8'], theme: {
      accent: '#B87A2E', accentDeep: '#8E5A1C', 'on-block': '#FBF5E8'
    } },
    { id: 'noir', name: '暗夜鎏金', en: 'Noir Gold', swatch: ['#14130F','#C9A45C','#F2EBDC'], theme: {
      paper: '#14130F', ink: '#F2EBDC', muted: 'rgba(242,235,220,.62)', line: 'rgba(242,235,220,.2)',
      accent: '#C9A45C', accentDeep: '#D9B877', 'on-block': '#14130F'
    } }
  ],

  '21-interlude': [
    { id: 'base', name: '墨绿象牙', en: 'Emerald & Ivory', swatch: ['#F5F2EA','#1F4D3B','#171512'], theme: null },
    { id: 'rosewood', name: '酒红', en: 'Rosewood', swatch: ['#F5F2EA','#9E2B3E','#171512'], theme: {
      accent: '#9E2B3E', accentDeep: '#7E1F30'
    } },
    { id: 'cobalt', name: '克莱因蓝', en: 'Klein Blue', swatch: ['#F5F2EA','#1C36D6','#171512'], theme: {
      accent: '#1C36D6', accentDeep: '#1630A8'
    } },
    { id: 'ink', name: '墨黑', en: 'Ink Black', swatch: ['#F5F2EA','#161512','#171512'], theme: {
      accent: '#161512', accentDeep: '#000000'
    } },
    { id: 'ochre', name: '赭石金', en: 'Ochre', swatch: ['#F5F2EA','#B87A2E','#171512'], theme: {
      accent: '#B87A2E', accentDeep: '#8E5A1C'
    } },
    { id: 'plum', name: '深紫', en: 'Deep Plum', swatch: ['#F5F2EA','#5B2359','#171512'], theme: {
      accent: '#5B2359', accentDeep: '#3E173D'
    } }
  ]
};
