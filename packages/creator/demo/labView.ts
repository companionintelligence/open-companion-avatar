import { cuts, ensembles } from '../src/index'
import { kinds, lights, poses, templates } from './labData'
export const panels = ['profile', 'face', 'assets', 'cards', 'motion'] as const
export function markup(zh: boolean) {
  const t = (en: string, cn: string) => (zh ? cn : en)
  const label = (id: string, text: string) => '<label for="lab-' + id + '">' + text + '</label>'
  const button = (id: string, text: string, primary = false) =>
    '<button id="lab-' + id + '"' + (primary ? ' class="strong"' : '') + '>' + text + '</button>'
  const options = (choices: readonly string[], labels?: readonly string[]) =>
    choices
      .map(
        (v, i) =>
          '<option value="' +
          v +
          '">' +
          (labels?.[i] ?? v[0].toUpperCase() + v.slice(1)) +
          '</option>',
      )
      .join('')
  const select = (
    id: string,
    text: string,
    choices: readonly string[],
    labels?: readonly string[],
  ) =>
    '<div>' +
    label(id, text) +
    '<select id="lab-' +
    id +
    '">' +
    options(choices, labels) +
    '</select></div>'
  const color = (id: string, text: string) =>
    '<label>' + text + '<input type="color" id="lab-' + id + '"></label>'
  const videoTypes = 'video/mp4,video/webm,video/quicktime,.mp4,.mov,.webm'
  const title = t('Character lab', '角色工坊')
  const tabs = zh
    ? ['角色', '面部', '素材', '出图', '动作']
    : ['Profile', 'Face', 'Assets', 'Cards', 'Motion']
  const kindsText = zh ? ['发型', '服装', '鞋子', '姿势'] : undefined
  return `<div class="labTop">
 <h2 id="lab-title">${title}</h2><span class="labBadge">${t('On device', '本地运行')}</span>
 ${button('lang', t('中文', 'EN'))}${button('apply', t('Apply design', '应用外观'), true)}
 <button id="lab-exit" aria-label="${t('Close', '关闭')}">×</button></div>
 <div class="labLeft">
 <div class="labTabs">${panels.map((id, i) => button(id, tabs[i])).join('')}</div>
 <fieldset id="lab-fields">
 <div id="lab-profile-panel">
 ${label('name', t('Character name', '角色名字'))}<input maxlength="54" id="lab-name">
 <div class="labRow">${button('save', t('Save locally', '保存到本地'), true)}${button('copy', t('Save a copy', '另存为'))}</div>
 ${label('bio', t('Profile', '角色介绍'))}<textarea id="lab-bio" rows="2" maxlength="480" placeholder="${t('A few details for your character sheet', '角色设定说明')}"></textarea>
 ${label('tags', t('Search tags', '搜索标签'))}<input maxlength="132" id="lab-tags">
 <div class="labRow">${button('fill', t('Suggest profile', '推荐介绍'))}${button('refs', t('+ Photos', '添加照片'))}</div>
 <input id="lab-images" hidden type="file" accept="image/jpeg,image/png,image/webp" multiple>
 <div id="lab-strip"></div>
 <p>${t('Add or paste up to six photos of one person. Pick the first for arm pose. Match estimates colors and the nearest styles.', '添加或粘贴同一人的六张以内照片。点击设为手臂姿势参考。自动匹配相近的颜色和造型。')}</p>
 <div class="labRow">${button('match', t('Match references', '匹配参考图'))}${button('fromPhotos', t('Fit face', '拟合面部'))}</div>
 ${button('head', t('Inspect SnapHead GLB', '查看 SnapHead GLB'))}
 <input type="file" id="lab-glb" hidden accept=".glb">
 <p>${t('SnapHead opens as a temporary textured and clay study. Your rig stays intact.', '临时查看带纹理和素模的多角度头像，保留原有骨骼。')}</p>
 </div>
 <div id="lab-face-panel">
 <b id="lab-fitted"></b>
 <p>${t('Use 1–6 photos or a 0.5–12 s video. Face forward, then turn slowly about 35° each way. Keep your expression relaxed and remove glasses.', '选择 1–6 张照片或一段 0.5–12 秒的视频。正对镜头，然后向左右各缓慢转头约 35 度。放松表情，摘下眼镜。')}</p>
 <div class="labRow">${button('fit', t('Fit from photos', '导入照片拟合'), true)}${button('fitTurn', t('Fit from video', '导入视频拟合'), true)}</div>
 <input id="lab-portraits" hidden type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,.jpg,.jpeg,.png,.webp">
 <input id="lab-turn" hidden type="file" accept="${videoTypes}">
 ${button('fitRefs', t('Use profile photos', '使用角色参考照'))}
 <div id="lab-evidence"></div>
 <details id="lab-proportions"><summary>${t('Fit body proportions', '拟合身体比例')}</summary>
 <p>${t('Use a front photo, 4–24 numbered views, or one 1–40 s full turn starting face-on. Show the feet and keep arms apart. Loose clothes affect the estimate. This adjusts build, hips and shoulders on the current rig.', '请正面站立，双臂张开，全身入镜。使用正面照、4–24 张按顺序编号的环绕照片，或 1–40 秒转身视频。宽松衣物会影响体型、臀围及肩宽估计。')}</p>
 ${select('mask', t('Background', '背景'), ['auto', 'plain'], zh ? ['本地人物分割', '纯色或透明'] : ['Local segmentation', 'Plain or transparent'])}
 <div class="labRow">${button('bodyFit', t('Choose body views', '选择身体照片或视频'))}${button('undoBuild', t('Undo body fit', '撤销身体拟合'))}</div>
 <input id="lab-bodyViews" type="file" multiple hidden accept="image/jpeg,image/png,image/webp,${videoTypes}">
 <p id="lab-measures"></p></details>
 <div class="labRow">${select('surface', t('Inspect surface', '查看表面'), ['skin', 'clay', 'coverage'], zh ? ['皮肤', '素模', '照片贡献'] : ['Skin', 'Clay', 'Photo coverage'])}</div>
 <p id="lab-legend" hidden>${t('Teal shows where photos contribute to the skin. Gray uses the base texture.', '青绿色表示照片贡献区域，灰色使用基础贴图。')}</p>
 <div class="labRow">${button('undoFit', t('Undo refit', '撤销重新拟合'))}${button('clearFit', t('Remove photo fit', '移除拟合'))}</div>
 <p>${t('Processing stays on device. Saved designs include face shape and skin detail. Only Profile saves the original references.', '全部在本地处理。保存的设计包含脸型和皮肤细节。仅角色页面保存参考图。')}</p>
 <hr><b>${t('Facial performance', '面部表演')}</b>
 <p>${t('Start facing forward in a 0.5–12 s clip. Capture tracks eyes, brows, lips, jaw and head turns. Audio stays out of the export.', '选择 0.5–12 秒的正面起始视频。追踪眼眉、嘴唇、下颌和头部转动，导出不含音频。')}</p>
 <div class="labRow">${button('capture', t('Track video', '追踪视频'), true)}${button('faceTest', t('Try expressions', '测试表情'))}</div>
 <input id="lab-movie" hidden type="file" accept="${videoTypes}">
 <p id="lab-recorded"></p>
 ${button('compose', t('Combine with motion and voice', '合并动作与语音'))}
 <div class="labRow">${button('faceGlb', t('Animated GLB', '动画 GLB'))}${button('faceLive', t('Live HTML', '实时 HTML'))}</div>
 <p>${t('Export your take here before closing. Apply design transfers appearance only.', '关闭前请在此导出表演。应用外观仅传递造型。')}</p>
 ${label('breeze', t('Hair and cloth wind', '头发和衣物风力'))}<input id="lab-breeze" type="range" min="0" max="1" step=".05" value=".2">
 <details id="lab-manual"><summary>${t('Pose the face', '调整面部')}</summary>
 <div class="labGrid">${[
   ['blink', t('Blink', '眨眼')],
   ['smile', t('Smile', '微笑')],
   ['jaw', t('Jaw', '下颌')],
   ['brows', t('Brows', '眉毛')],
   ['gaze', t('Gaze', '视线')],
   ['pucker', t('Pucker', '噘嘴')],
 ]
   .map(
     ([id, text]) =>
       '<div>' +
       label(id, text) +
       '<input type="range" min="' +
       (id === 'gaze' ? -1 : 0) +
       '" max="1" step=".01" value="0" id="lab-' +
       id +
       '"></div>',
   )
   .join('')}</div>
 ${button('still', t('Reset pose', '重置表情'))}${button('resume', t('Replay take', '重播'))}
 </details>
 </div>
 <div id="lab-assets-panel">
 <div class="labGrid">
 ${select('cut', t('Hairstyle', '发型'), cuts, zh ? ['短发', '侧分', '卷发', '波波头', '波浪', '发髻', '无'] : undefined)}
 ${select('look', t('Wardrobe', '服装'), Object.keys(ensembles), zh ? ['牛仔', '细条纹', '夹克', '西装', '短袖', '衬衫与半裙'] : Object.values(ensembles))}
 ${select('foot', t('Footwear', '鞋子'), ['casual', 'dress'], zh ? ['休闲', '正装'] : undefined)}
 ${select('expression', t('Expression', '表情'), ['neutral', 'smile', 'surprise'], zh ? ['自然', '微笑', '惊讶'] : undefined)}
 </div>
 <div class="labColors">${color('hairColor', t('Hair', '头发'))}${color('top', t('Outfit tint', '服装色调'))}${color('shoes', t('Shoes', '鞋子'))}</div>
 ${select('pose', t('Pose', '姿势'), poses, zh ? ['站立', '行走', '挥手', '参考手臂'] : undefined)}
 <hr>
 ${select('kind', t('Isolate a reusable asset', '单独保存素材'), kinds, kindsText)}
 <div class="labRow">${button('saveItem', t('Save asset', '保存素材'), true)}${button('assetPng', t('Asset PNG', '素材 PNG'))}</div>
 <p>${t('Choose a saved asset below to wear it. Outfits include footwear. Apply shoes last to override.', '选择下方素材试穿。服装包含鞋子，最后可单独换鞋。')}</p>
 </div>
 <div id="lab-cards-panel">
 ${select('layout', t('Layout', '排版'), templates, zh ? ['经典 4:3', '影棚 3:2', '白底三视图 16:9', '服装参考 3:2', '场景 3:4'] : ['Classic study   ·   4∶3', 'Studio panels   ·   3∶2', 'White lineup   ·   16∶9', 'Outfit reference   ·   3∶2', 'Scene portrait   ·   3∶4'])}
 <div class="labGrid">${select('background', t('Backdrop', '背景'), lights, zh ? ['纸白', '蓝灰', '夕阳', '夜色'] : undefined)}
 ${select('stance', t('Pose', '姿势'), poses, zh ? ['站立', '行走', '挥手', '参考手臂'] : undefined)}</div>
 ${label('notes', t('Scene notes', '场景说明'))}<textarea maxlength="420" rows="2" id="lab-notes"></textarea>
 <p>${t('Backdrop keywords include warm, cool, night and white. The following views use your actual 3D model.', '支持暖、蓝、夜、白等背景关键词。所有视角均使用当前三维模型。')}</p>
 <div class="labRow">${button('proof', t('Preview sheet', '预览'))}${button('png', t('Export PNG', '导出 PNG'), true)}</div>
 ${button('print', t('Save to gallery', '保存到图库'))}
 </div>
 <div id="lab-motion-panel">
 ${label('prompt', t('Direct a performance', '英文动作描述'))}<textarea rows="4" maxlength="240" id="lab-prompt"></textarea>
 <p>${t('Use English. Separate up to four actions with “then”. Add timing such as “for 2 seconds”.', '用英文 then 连接最多四个动作。可加 for 2 seconds 指定时长。')}</p>
 <div class="labGrid"><div>${label('seconds', t('Seconds', '秒'))}<input id="lab-seconds" type="number" min="2" max="10" value="5"></div>
 <div>${label('seed', t('Seed', '种子'))}<input id="lab-seed" type="number" min="0" max="2147483647" value="42"></div></div>
 <div class="labRow">${button('generate', t('Generate locally', '本地生成'), true)}${button('again', t('Vary seed', '更换种子'))}</div>
 <p id="lab-take"></p>
 <hr><b>${t('Performance layers', '表演图层')}</b>
 ${select('faceLayer', t('Face and head', '面部与头部'), ['prompt', 'capture', 'check'], zh ? ['根据提示', '已追踪视频', '测试表情'] : ['From prompt', 'Tracked video', 'Expression check'])}
 ${button('trackFace', t('Track a face video', '追踪面部视频'))}
 <div class="labRow">${button('speech', t('Add speech', '添加语音'))}${button('removeSpeech', t('Remove speech', '移除语音'))}</div>
 <input type="file" hidden id="lab-audio" accept="audio/*">
 <div id="lab-audioOptions">${select('includeSpeech', t('Voice export', '语音导出'), ['silent', 'live'], zh ? ['仅嘴型动画', '实时 HTML 包含录音'] : ['Lip motion only', 'Include recording in Live HTML'])}</div>
 <p id="lab-mix"></p>
 <p>${t('Speech drives the lips. All layers start together at their original speed. GLB never includes audio.', '语音驱动口型。所有图层原速同步开始。GLB 不含音频。')}</p>
 ${label('wind', t('Hair and cloth wind', '头发和衣物风力'))}<input id="lab-wind" type="range" min="0" max="1" step=".05" value=".2">
 <div class="labRow">${button('bake', t('Animated GLB', '动画 GLB'))}${button('live', t('Live HTML', '实时 HTML'))}</div>
 <p>${t('GLB bakes cloth for the included clips. The offline HTML runs the cloth solver as you play. Apply design transfers appearance only.', 'GLB 烘焙已有动画的衣物运动。离线 HTML 支持实时布料模拟。应用外观仅传递造型。')}</p>
 </div>
 <div id="lab-collection"><hr><b id="lab-library"></b>
 <input id="lab-query" type="search" aria-label="${t('Search library', '搜索')}" placeholder="${t('Search names, looks and tags', '搜索名字、造型或标签')}">
 <div id="lab-items"></div>
 <details><summary>${t('Library files', '素材库文件')}</summary>
 <p>${t('Backups include saved reference photos. Store privately. Imports add copies.', '备份包含已保存的参考照片，请妥善保管。导入的内容将存为副本。')}</p>
 <div class="labRow">${button('backup', t('Backup JSON', '备份 JSON'))}${button('import', t('Merge JSON', '合并 JSON'))}</div>
 <input id="lab-json" hidden type="file" accept=".json"></details></div>
 </fieldset></div>
 <div class="labRight"><div id="lab-stage"><canvas id="lab-canvas" width="800" height="920" tabindex="0" aria-label="${t('Drag or use arrow keys to orbit', '拖动或用方向键旋转')}"></canvas></div>
 <div class="labBottom"><div class="labProgress"><div id="lab-status" role="status"></div><button id="lab-cancel" hidden>${t('Cancel', '取消')}</button></div>
 <div class="labBar">
 ${button('model', t('Back to 3D', '返回三维'))}
 ${button('focus', t('Full body', '全身'))}
 ${button('spin', t('Orbit', '旋转'))}
 <select id="lab-speed" aria-label="${t('Speed', '速度')}"><option value="1">1×</option><option value=".5">½×</option><option value=".25">¼×</option></select>
 <input id="lab-zoom" aria-label="${t('Zoom', '缩放')}" type="range" min=".78" max="1.85" value="1" step=".01">
 ${button('play', t('Play', '播放'))}<input id="lab-time" aria-label="${t('Time', '时间')}" type="range" min="0" value="0" step=".01">
 </div></div></div>`
}
