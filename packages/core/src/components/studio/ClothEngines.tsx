export function ClothEngines({ tools = false }: { tools?: boolean }) {
  return (
    <div className="studio-links">
      <a
        href="/assets/studio-v1/CompanionClothPortable.mjs"
        download
        title="Drive live cloth with world matrices in your own renderer, without engine dependencies"
      >
        Portable cloth module
      </a>
      <a href="/assets/studio-v1/CompanionClothPlayCanvas.mjs" download title="Import loadStudioAvatar with PlayCanvas">
        PlayCanvas cloth module
      </a>
      <a
        href="/assets/studio-v1/CompanionClothBabylon.mjs"
        download
        title="Import loadStudioAvatar with Babylon.js core and loaders"
      >
        Babylon.js cloth module
      </a>
      <a
        href="/assets/studio-v1/CompanionCloth.mjs"
        download
        title="Register CompanionClothPlugin on GLTFLoader and use the cloth mixer"
      >
        Three.js loader plugin
      </a>
      <a
        href="/assets/studio-v1/CompanionCloth.gd"
        download
        title="Attach this script to a Node3D in Godot 4 and choose a Studio GLB"
      >
        Godot cloth component
      </a>
      <a
        href="/assets/studio-v1/CompanionClothImporter.cs"
        download
        title="Save in Assets/Editor in Unity 6 and import the GLB from the Assets menu"
      >
        Unity cloth importer
      </a>
      <a href="/assets/studio-v1/companion_cloth.py" download>
        Blender cloth add-on
      </a>
      {tools && (
        <>
          <a href="/assets/studio-v1/live-cloth.html" download>
            Download offline player
          </a>
          <a
            href="/assets/studio-v1/live-cloth.mjs"
            download
            title="Advance the solver manually after updating your animation mixer"
          >
            Three.js module
          </a>
        </>
      )}
    </div>
  )
}
