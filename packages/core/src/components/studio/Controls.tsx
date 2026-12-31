import { PackShelf } from './Workshop'
import {
  cuts,
  shoeStyle,
  brows,
  ensembles,
  complexionNames,
  sculpt,
  type Portrait,
  collarNames,
  hasWings,
  isCreature,
  usesOwnMotion,
  facialHairStyles,
  materials,
  hairstyles,
  faceDials,
  makeupLooks,
  applyMakeup,
  clips,
  earrings,
  pigments as detailColors,
  outfits,
  type Recipe,
} from '@ci-avatar/creator/recipes'
import { ClothEngines } from './ClothEngines'
import { Check, Palette, Volume2, Square } from 'lucide-react'
import { useState, type RefObject } from 'react'
import { portraitOf } from '../../services/characters'
import { AvatarOptions } from '../scene/avatar/AvatarOptions'
import {
  changeFace,
  channelNames,
  dyes,
  fabrics,
  frameOf,
  frames,
  roles,
  skinTones,
  voices,
  type Design,
  type Hair,
  type Outfit,
  type Panel,
  type pigments,
  type scales,
} from './design'
import { actions, expressions, readMoves, sampleLine, type Pose } from './preview'

type Pigment = (typeof pigments)[number]
type Scale = (typeof scales)[number]

interface Props {
  panel: Panel
  design: Design
  edit: (change: Partial<Design>, continuous?: boolean) => void
  pose: Pose
  poseAs: (change: Partial<Pose>) => void
  speaking: boolean
  hear: () => void
  nameField: RefObject<HTMLInputElement | null>
}

const shapeNames: Record<Scale, string> = {
  height: 'Height',
  build: 'Build',
  width: 'Face width',
  jaw: 'Jaw width',
  nose: 'Nose depth',
  spacing: 'Eye spacing',
}

function Sequence({ pose, poseAs }: Pick<Props, 'pose' | 'poseAs'>) {
  const [text, setText] = useState('Wave then clap')
  const moves = readMoves(text)
  return (
    <div>
      <label>
        Move sequence
        <input
          type="text"
          value={text}
          maxLength={100}
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <p>Use up to six moves from the list, separated by commas or “then”.</p>
      {pose.remaining ? (
        <button type="button" className="studio-hear" onClick={() => poseAs({ action: 'Idle' })}>
          Stop sequence
        </button>
      ) : (
        <button
          type="button"
          className="studio-hear"
          disabled={!moves}
          onClick={() =>
            moves &&
            poseAs({
              action: moves[0],
              remaining: moves.slice(1),
              view: 'Body',
              paused: false,
            })
          }
        >
          Play sequence
        </button>
      )}
    </div>
  )
}

const eyeColors = {
  Brown: '#663e2b',
  Hazel: '#927445',
  Green: '#628367',
  Blue: '#5483ac',
  Gray: '#7a8694',
  Black: '#241c1c',
}
function Colors({
  heading,
  value,
  set,
  choices = dyes,
}: {
  heading: string
  value: string
  set: (hex: string) => void
  choices?: Record<string, string>
}) {
  return (
    <fieldset>
      <legend>{heading}</legend>
      <div className="studio-swatches">
        {Object.entries(choices).map(([name, color]) => (
          <button
            key={name}
            type="button"
            aria-label={heading + ' · ' + name}
            title={name}
            aria-pressed={color === value}
            onClick={() => set(color)}
          >
            <span style={{ backgroundColor: color }}>
              {color === value && <Check aria-hidden size={16} />}
            </span>
          </button>
        ))}
        <label className="studio-color" style={{ backgroundColor: value }} title="Custom color">
          <Palette aria-hidden size={17} />
          <input
            type="color"
            value={value || '#684432'}
            aria-label={'Custom ' + heading.toLowerCase()}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      </div>
    </fieldset>
  )
}

function WorkshopOptions({
  panel,
  r,
  edit,
  poseAs,
}: Pick<Props, 'panel' | 'edit' | 'poseAs'> & { r: Recipe }) {
  const set = (change: Partial<Recipe>, continuous = false) =>
    edit({ workshop: { ...r, ...change } }, continuous)
  const size = (
    key:
      | 'height'
      | 'build'
      | 'earSize'
      | 'eyeSize'
      | 'headSize'
      | 'shoulders'
      | 'hips'
      | 'age'
      | 'faceWidth'
      | keyof typeof faceDials
      | 'clothMotion'
      | 'hairMotion',
    label: string,
  ) => (
    <label className="studio-slider">
      <span>
        {label}
        <span>{r[key] ?? (key === 'hairMotion' ? 65 : 0)}</span>
      </span>
      <input
        type="range"
        aria-label={label}
        min={
          key === 'hairMotion' || key === 'clothMotion' || (r.portrait && key === 'age') ? 0 : -100
        }
        max={100}
        value={r[key] ?? (key === 'hairMotion' ? 65 : 0)}
        onFocus={() =>
          poseAs({
            view: panel === 'Profile' || panel === 'Outfit' ? 'Body' : 'Face',
          })
        }
        onChange={(e) => set({ [key]: e.target.valueAsNumber }, true)}
      />
    </label>
  )
  const color = (
    key: 'skin' | 'hairColor' | 'iris' | 'top' | 'bottom' | 'shoes' | 'accent',
    heading: string,
    choices?: Record<string, string>,
  ) => (
    <Colors
      heading={heading}
      value={r[key]}
      choices={choices}
      set={(value) => set({ [key]: value }, true)}
    />
  )
  const creature = isCreature(r.family)
  const human = r.family === 'person' || r.family === 'elf'
  const portrait = r.portrait
  function portraitMenu(
    key: 'brow' | 'complexion' | 'look' | 'cut' | 'footwear',
    label: string,
    items: readonly string[],
  ) {
    if (!portrait) return
    const current = portrait
    return (
      <fieldset>
        <legend>{label}</legend>
        <div
          className={
            key === 'cut' ? 'studio-bases studio-workshop studio-humans' : 'studio-choices'
          }
        >
          {items.map((id) => (
            <button
              type="button"
              key={id}
              aria-pressed={(key==='footwear'?shoeStyle(current):current[key]) === id}
              onClick={() => set({ portrait: { ...current, [key]: id } })}
            >
              {key === 'cut' && (
                <img
                  width={240}
                  height={240}
                  alt=""
                  src={
                    new URL(`../../../../creator/demo/portraits/cut-${id}.webp`, import.meta.url)
                      .href
                  }
                />
              )}
              <span>
                {key === 'look'
                  ? ensembles[id as Portrait['look']]
                  : id[0].toUpperCase() + id.slice(1)}
              </span>
            </button>
          ))}
        </div>
      </fieldset>
    )
  }
  if (panel === 'Profile')
    return (
      <>
        {size('height', 'Height')}
        {size('build', 'Build')}
        {!creature && (
          <>
            {!portrait && (
              <label className="studio-check">
                <input
                  type="checkbox"
                  checked={r.seated ?? false}
                  onChange={(e) => {
                    set({ seated: e.target.checked })
                    poseAs({
                      view: 'Body',
                      yaw: e.target.checked ? 30 : 0,
                      action: 'Idle',
                    })
                  }}
                />
                Seated in wheelchair
              </label>
            )}
            {size('shoulders', 'Shoulder width')}
            {size('hips', 'Hip width')}
          </>
        )}
      </>
    )
  if (panel === 'Face')
    return (
      <>
        {portrait ? (
          <>
            {portraitMenu('complexion', 'Complexion', complexionNames)}
            {(Object.keys(sculpt) as (keyof typeof sculpt)[]).map((key) => (
              <label className="studio-slider" key={key}>
                <span>
                  {sculpt[key]}
                  <span>{portrait[key]}</span>
                </span>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  aria-label={sculpt[key]}
                  value={portrait[key]}
                  onChange={(e) =>
                    set(
                      {
                        portrait: {
                          ...portrait,
                          [key]: e.target.valueAsNumber,
                        },
                      },
                      true,
                    )
                  }
                />
              </label>
            ))}
          </>
        ) : (
          color(
            'skin',
            human ? 'Skin tone' : r.family === 'robot' ? 'Shell color' : 'Fur color',
            human ? Object.fromEntries(skinTones.map((s, i) => ['Tone ' + (i + 1), s])) : undefined,
          )
        )}
        {color('iris', 'Eye color', eyeColors)}
        {size('headSize', 'Head size')}
        {size('eyeSize', 'Eye size')}
        {size('earSize', r.family === 'robot' ? 'Earpiece size' : 'Ear size')}
        {human && (
          <>
            {size('faceWidth', 'Face width')}
            {size('age', 'Age detail')}
            {(Object.keys(faceDials) as (keyof typeof faceDials)[]).map((key) => (
              <div key={key}>{size(key, faceDials[key])}</div>
            ))}
            <label className="studio-check">
              <input
                type="checkbox"
                checked={r.freckles ?? !portrait}
                onChange={(e) => set({ freckles: e.target.checked })}
              />
              Freckles
            </label>
          </>
        )}
        {human && (
          <>
            <fieldset>
              <legend>Makeup</legend>
              <div className="studio-choices">
                {makeupLooks.map(({ name, settings }, i) => {
                  const next = applyMakeup(r, i)
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={(['lipstick', 'blush', 'shadow', 'eyeliner'] as const).every(
                        (k) => r[k] === next[k],
                      )}
                      onClick={() => edit({ workshop: next })}
                    >
                      {Object.values(settings).map((c, i) =>
                        typeof c === 'string' ? (
                          <i
                            aria-hidden="true"
                            key={i}
                            style={{
                              display: 'inline-block',
                              width: 12,
                              height: 12,
                              borderRadius: 12,
                              background: c,
                              marginRight: 3,
                            }}
                          />
                        ) : null,
                      )}
                      {name}
                    </button>
                  )
                })}
              </div>
              {(['lipstick', 'shadow', 'blush', 'jewelry'] as const).map((key) => (
                <div key={key} className="studio-paint">
                  <label>
                    {key === 'jewelry' ? 'Jewelry' : key[0].toUpperCase() + key.slice(1)}
                    <input
                      type="color"
                      value={r[key] ?? detailColors[key]}
                      onChange={(e) => set({ [key]: e.target.value }, true)}
                    />
                  </label>
                  <button
                    type="button"
                    aria-label={'Reset ' + key}
                    disabled={!r[key]}
                    onClick={() => {
                      const next = { ...r }
                      delete next[key]
                      edit({ workshop: next })
                    }}
                  >
                    {r[key] ? 'Reset' : key === 'jewelry' ? 'Gold' : 'Off'}
                  </button>
                </div>
              ))}
              <label className="studio-check">
                <input
                  type="checkbox"
                  checked={!!r.eyeliner}
                  onChange={(e) => set({ eyeliner: e.target.checked })}
                />
                Winged liner
              </label>
            </fieldset>
            <fieldset>
              <legend>Earrings</legend>
              <div className="studio-choices">
                {earrings.map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={(r.earrings ?? 'none') === v}
                    onClick={() => set({ earrings: v })}
                  >
                    {v === 'none' ? 'No earrings' : v[0].toUpperCase() + v.slice(1)}
                  </button>
                ))}
              </div>
              <label className="studio-check">
                <input
                  type="checkbox"
                  checked={!!r.noseRing}
                  onChange={(e) => set({ noseRing: e.target.checked })}
                />
                Nose ring
              </label>
            </fieldset>
          </>
        )}
        {!creature && (
          <label className="studio-check">
            <input
              type="checkbox"
              checked={r.glasses}
              onChange={(e) => set({ glasses: e.target.checked })}
            />
            Glasses
          </label>
        )}
      </>
    )
  if (panel === 'Hair' && creature) return color('hairColor', 'Mane color')
  if (panel === 'Hair')
    return (
      <>
        {portrait ? (
          <>
            {portraitMenu('cut', 'Hairstyle', cuts)}
            {portraitMenu('brow', 'Eyebrows', brows)}
          </>
        ) : (
          <>
            <fieldset>
              <legend>Hairstyle</legend>
              <div className="studio-bases studio-workshop">
                {hairstyles.map((hair) => (
                  <button
                    type="button"
                    key={hair}
                    aria-pressed={hair === r.hair}
                    onClick={() => set({ hair })}
                  >
                    <img
                      alt=""
                      width={320}
                      height={224}
                      src={
                        new URL(
                          `../../../../creator/demo/portraits/hair-${hair}.webp`,
                          import.meta.url,
                        ).href
                      }
                    />
                    <span>
                      {hair === 'wrap' ? 'Head wrap' : hair[0].toUpperCase() + hair.slice(1)}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Hair accessories</legend>
              <div className="studio-choices">
                {clips.map((clip) => (
                  <button
                    key={clip}
                    type="button"
                    aria-pressed={(r.clip ?? 'none') === clip}
                    onClick={() => set({ clip })}
                  >
                    {clip === 'none' ? 'No clip' : clip[0].toUpperCase() + clip.slice(1)}
                  </button>
                ))}
              </div>
            </fieldset>
          </>
        )}
        {human && (
          <fieldset>
            <legend>Facial hair</legend>
            <div className="studio-choices">
              {facialHairStyles.map((facialHair) => (
                <button
                  type="button"
                  key={facialHair}
                  aria-pressed={(r.facialHair ?? 'none') === facialHair}
                  onClick={() => set({ facialHair })}
                >
                  {facialHair[0].toUpperCase() + facialHair.slice(1)}
                </button>
              ))}
            </div>
          </fieldset>
        )}
        {(portrait ? portrait.cut !== 'none' : r.hair !== 'wrap' && r.hair !== 'none') &&
          size('hairMotion', 'Hair motion')}
        {(portrait || r.hair !== 'none' || (human && r.facialHair && r.facialHair !== 'none')) &&
          color('hairColor', r.hair === 'wrap' ? 'Wrap color' : 'Hair color')}
      </>
    )
  if (panel === 'Outfit' && portrait)
    return (
      <>
        {portraitMenu('look', 'Outfit', Object.keys(ensembles))}
        {portraitMenu('footwear','Shoes',['dress','casual'])}
        {color('top', 'Outfit tint')}
        {color('shoes', 'Shoe tint')}
      </>
    )
  if (panel === 'Outfit')
    return (
      <>
        {!creature && size('clothMotion', 'Export hem motion')}
        {!creature && <PackShelf recipe={r} apply={(workshop) => edit({ workshop })} />}
        <fieldset>
          <legend>Style</legend>
          <div className="studio-choices">
            {outfits.map((outfit) => (
              <button
                type="button"
                key={outfit}
                aria-pressed={outfit === r.outfit}
                onClick={() => set({ outfit })}
              >
                {creature
                  ? collarNames[outfit]
                  : outfit === 'flight'
                    ? 'Flight suit'
                    : outfit[0].toUpperCase() + outfit.slice(1)}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Material</legend>
          <div className="studio-choices">
            {materials.map((material) => (
              <button
                type="button"
                key={material}
                aria-pressed={(r.material ?? 'woven') === material}
                onClick={() => set({ material })}
              >
                {material[0].toUpperCase() + material.slice(1)}
              </button>
            ))}
          </div>
        </fieldset>
        {color('top', creature ? 'Collar' : 'Top')}
        {color('bottom', creature ? 'Markings' : 'Bottom')}
        {color('shoes', creature ? 'Paws' : 'Shoes')}
        {color('accent', 'Accent')}
      </>
    )
  return null
}

export function Controls({
  panel,
  design: d,
  edit,
  pose,
  poseAs,
  hear,
  speaking,
  nameField,
}: Props) {
  const group = frameOf(d.face)
  const customMotion = !pose.rig && usesOwnMotion(d.workshop)
  const color = (key: Pigment) => (
    <Colors heading={channelNames[key]} value={d[key]} set={(hex) => edit({ [key]: hex })} />
  )
  const slider = (key: Scale) => (
    <label className="studio-slider">
      <span>
        {shapeNames[key]}
        <span>
          {d[key] > 0 && '+'}
          {d[key]}
        </span>
      </span>
      <input
        type="range"
        aria-label={shapeNames[key]}
        min={-100}
        max={100}
        value={d[key]}
        onFocus={() => poseAs({ view: panel === 'Profile' ? 'Body' : 'Face' })}
        onChange={(e) => edit({ [key]: e.target.valueAsNumber }, true)}
      />
    </label>
  )
  return (
    <div className="studio-fields" key={panel}>
      {panel === 'Profile' && (
        <>
          <label>
            Avatar name
            <input
              ref={nameField}
              type="text"
              value={d.name}
              maxLength={32}
              autoComplete="off"
              placeholder="Choose a name"
              onChange={(e) => edit({ name: e.target.value }, true)}
            />
          </label>
          {!d.workshop && (
            <fieldset>
              <legend>Starting face</legend>
              <div className="studio-bases">
                {frames.flatMap((frame) =>
                  frame.faces.map((face) => (
                    <button
                      key={face}
                      type="button"
                      aria-pressed={d.face === face}
                      onClick={() => edit(changeFace(d, face))}
                    >
                      <img alt="" width={80} height={100} src={portraitOf(AvatarOptions[face])} />
                      <span>{face}</span>
                    </button>
                  )),
                )}
              </div>
              <p>Switching body types also fits a matching hairstyle and outfit.</p>
            </fieldset>
          )}
          <label>
            Role
            <select
              value={d.role}
              onChange={(e) => edit({ role: e.target.value as Design['role'] })}
            >
              {Object.keys(roles).map((role) => (
                <option key={role}>{role}</option>
              ))}
            </select>
          </label>
          <p>Plays {roles[d.role]} when you connect a language model.</p>
          {!d.workshop && (
            <>
              {slider('height')}
              {slider('build')}
            </>
          )}
        </>
      )}
      {d.workshop && <WorkshopOptions r={d.workshop} {...{ panel, edit, poseAs }} />}
      {panel === 'Face' && !d.workshop && (
        <>
          <fieldset>
            <legend>Skin tone</legend>
            <div className="studio-swatches">
              {skinTones.map((tone, i) => (
                <button
                  type="button"
                  key={tone}
                  aria-label={'Skin tone ' + (i + 1)}
                  aria-pressed={!d.tone && d.skin === i}
                  onClick={() => edit({ skin: i, tone: undefined })}
                >
                  <span style={{ backgroundColor: tone }}>
                    {!d.tone && d.skin === i && <Check aria-hidden size={16} />}
                  </span>
                </button>
              ))}
              <label
                className="studio-color"
                style={{ backgroundColor: d.tone ?? skinTones[d.skin] }}
                title="Custom skin tone"
              >
                <Palette aria-hidden size={17} />
                <input
                  type="color"
                  aria-label="Custom skin tone"
                  value={d.tone ?? skinTones[d.skin]}
                  onChange={(e) => edit({ tone: e.target.value }, true)}
                />
              </label>
            </div>
          </fieldset>
          <Colors
            heading="Eye color"
            choices={eyeColors}
            value={d.iris ?? ''}
            set={(iris) => edit({ iris }, true)}
          />
          {d.iris && (
            <div>
              <button
                className="studio-hear"
                type="button"
                onClick={() => edit({ iris: undefined })}
              >
                Restore original eyes
              </button>
            </div>
          )}
          {slider('width')}
          {slider('jaw')}
          {slider('spacing')}
          {slider('nose')}
          <label className="studio-check">
            <input
              type="checkbox"
              checked={d.glasses}
              onChange={(e) => edit({ glasses: e.target.checked })}
            />
            Glasses
          </label>
        </>
      )}
      {panel === 'Hair' && !d.workshop && (
        <>
          <fieldset>
            <legend>Hairstyle</legend>
            <div className="studio-bases">
              {Object.entries(group.cuts).map(([id, label]) => (
                <button
                  type="button"
                  key={id}
                  aria-pressed={id === d.hair}
                  onClick={() => edit({ hair: id as Hair })}
                >
                  <img
                    alt=""
                    width={80}
                    height={100}
                    src={portraitOf(AvatarOptions[id as keyof typeof AvatarOptions])}
                  />
                  <span>{label}</span>
                </button>
              ))}
              {d.fit?.hairMap && (
                <button
                  type="button"
                  aria-pressed={d.hair === 'photo'}
                  onClick={() => edit({ hair: 'photo' })}
                >
                  Photo hair
                </button>
              )}
              <button
                type="button"
                aria-pressed={d.hair === 'none'}
                onClick={() => edit({ hair: 'none' })}
              >
                None
              </button>
            </div>
          </fieldset>
          {d.hair !== 'none' && color('hairColor')}
        </>
      )}
      {panel === 'Outfit' && !customMotion && (
        <>
          {!d.workshop && (
            <fieldset>
              <legend>Style</legend>
              {(d.fit?.body?.shirt || d.fit?.body?.fabricMaps) && (
                <div className="studio-choices">
                  <button
                    type="button"
                    onClick={() => {
                      const body = { ...d.fit!.body! }
                      delete body.shirt
                      delete body.fabricMaps
                      edit({ fit: { ...d.fit!, body } })
                    }}
                  >
                    {d.fit?.body?.fabricMaps ? 'Remove clothing detail' : 'Remove shirt detail'}
                  </button>
                </div>
              )}
              <div className="studio-choices">
                {Object.entries(group.looks).map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    aria-pressed={key === d.outfit}
                    onClick={() => edit({ outfit: key as Outfit })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <fieldset>
            <legend>Cloth physics</legend>
            <div className="studio-choices">
              {fabrics.map((fabric) => (
                <button
                  type="button"
                  key={fabric}
                  aria-pressed={(d.fabric ?? 'Cotton') === fabric}
                  onClick={() => edit({ fabric })}
                >
                  {fabric}
                </button>
              ))}
            </div>
            {d.workshop?.portrait ? <p>Choose Animated GLB to record the fabric. Open Character lab for an offline scene that responds to new movements.</p> : <><p>
              Reopen a GLB in Profile to simulate fabric with a new move. The 3D model also includes
              spring joints for VRMC_springBone engines. For Unity 6, save the importer in
              Assets/Editor and use the Assets menu to import the GLB.
            </p>
            <ClothEngines tools /></>}
          </fieldset>
          {!d.workshop && (
            <label className="studio-check">
              <input
                type="checkbox"
                checked={d.cape ?? false}
                onChange={(e) => {
                  edit({ cape: e.target.checked })
                  poseAs({ view: 'Body', yaw: e.target.checked ? 135 : 0 })
                }}
              />
              Draped cape
            </label>
          )}
          {(d.fabric !== 'Off' ||
            (d.workshop?.portrait &&
              d.workshop.portrait.cut !== 'none' &&
              d.workshop.hairMotion !== 0)) && (
            <label className="studio-slider">
              <span>
                Breeze <span>{d.breeze ?? 0}%</span>
              </span>
              <input
                type="range"
                aria-label="Breeze"
                min={0}
                max={100}
                value={d.breeze ?? 0}
                onChange={(e) => edit({ breeze: e.target.valueAsNumber }, true)}
              />
            </label>
          )}
          {!d.workshop && (
            <>
              {color('top')}
              {color('bottom')}
              {color('shoes')}
            </>
          )}
        </>
      )}
      {panel === 'Motion' && (
        <>
          <fieldset>
            <legend>Default voice</legend>
            <div className="studio-choices">
              {(Object.keys(voices) as Design['voice'][]).map((key) => (
                <button
                  type="button"
                  key={key}
                  aria-pressed={d.voice === key}
                  onClick={() => edit({ voice: key })}
                >
                  {key} · {voices[key].accent.slice(3)}
                </button>
              ))}
            </div>
            <button type="button" className="studio-hear" onClick={hear}>
              {speaking ? <Square size={15} aria-hidden /> : <Volume2 size={16} aria-hidden />}
              {speaking ? 'Stop sample' : 'Play voice sample'}
            </button>
            {speaking && <p>{sampleLine}</p>}
            <p>
              Recorded Kokoro sample. The live voice depends on your speech engine and voice
              settings.
            </p>
          </fieldset>
          <fieldset>
            <legend>Try an expression</legend>
            <div className="studio-choices">
              {(Object.keys(expressions) as Pose['expression'][]).map((expression) => (
                <button
                  type="button"
                  key={expression}
                  aria-pressed={!pose.faceTake && pose.expression === expression}
                  onClick={() => poseAs({ expression, faceTake: undefined, view: 'Face' })}
                >
                  {expression}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Try a move</legend>
            <div className="studio-choices">
              {(
                (customMotion
                  ? [
                      'Idle',
                      'Wave',
                      'Walk',
                      'Talk',
                      ...(hasWings(d.workshop?.family) ? ['Fly'] : []),
                    ]
                  : Object.keys(actions)) as Pose['action'][]
              ).map((action) => (
                <button
                  type="button"
                  key={action}
                  aria-pressed={!pose.generated && !pose.take && pose.action === action}
                  onClick={() => poseAs({ action, view: 'Body', paused: false })}
                >
                  {customMotion && action === 'Walk' && d.workshop?.seated ? 'Roll' : action}
                </button>
              ))}
            </div>
            <p>
              {pose.action === 'Touch pads'
                ? 'Check reach with both hands. Each pad lights up when a palm reaches it.'
                : 'Expressions and moves are for the preview. Your avatar responds naturally in the scene.'}
            </p>
          </fieldset>
          {!customMotion && <Sequence pose={pose} poseAs={poseAs} />}
        </>
      )}
    </div>
  )
}
