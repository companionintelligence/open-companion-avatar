import type { MeshStandardMaterial } from 'three'

// Preview-only approximation to diffusion across a curved surface. Keep the
// ordinary PBR shader for the specular lobes and for renderers without a
// custom shader hook. The pigments, normal maps and roughness ship in GLB.
const source = '#include <lights_physical_pars_fragment>'
const scatter = `
#if !defined( FLAT_SHADED ) && defined( RE_Direct )
void skinLight( const in IncidentLight lamp, const in vec3 pos, const in vec3 n,
  const in vec3 viewDir, const in vec3 coatNormal, const in PhysicalMaterial material,
  inout ReflectedLight accum ) {
  vec3 previous = accum.directDiffuse;
  RE_Direct( lamp, pos, n, viewDir, coatNormal, material, accum );

  // Average max(0, dot(N,L)) over a neighbourhood. Red wavelengths travel
  // farther, so red diffuse follows the posed surface normal more closely
  // than its pore map. On flat skin the angular spread approaches zero.
  vec3 broad = normalize( vNormal );
  float curvature = length( fwidth( broad ) ) / max( length( fwidth( vViewPosition ) ), 0.00004 );
  vec3 radius = clamp( curvature * vec3(0.0038,0.0017,0.00095), 0.004, 0.48 );
  float fine = dot( n, lamp.direction );
  vec3 mu = mix( vec3(fine), vec3(dot(broad, lamp.direction)), vec3(0.79,0.48,0.27) );
  vec3 edge = max( radius - abs( mu ), 0.0 );
  vec3 average = max( mu, 0.0 ) + edge * edge / ( 4.0 * radius );
  // The positive lobe gains radius² / 6 in the integral over [-1,1].
  average /= 1.0 + ( radius * radius ) / 3.0;
  vec3 delta = ( average - max( fine, 0.0 ) ) * lamp.color
      * BRDF_Lambert( material.diffuseContribution );
  accum.directDiffuse = max( previous, accum.directDiffuse + delta );
}
#undef RE_Direct
#define RE_Direct skinLight
#endif
`

export function softenSkin(material: MeshStandardMaterial) {
  material.onBeforeCompile = (program) => {
    program.fragmentShader = program.fragmentShader.replace(source, source + scatter)
  }
  material.customProgramCacheKey = () => 'WorkshopSkinDiffusion1'
}
