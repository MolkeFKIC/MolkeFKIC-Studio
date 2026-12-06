// TEXTURE tab: help text for the Light box's sky, Unity look, views and model wireframe. src/help/manual.ts shows it in the HELP window.
export const LIGHTING_HELP: { title: string; items: [string, string][] } = {
  title: 'Light box: sky, Unity look and views',
  items: [
    ['Unity look', 'One click sets the light box like a new Unity scene: the sun at 50 degrees and warm white, the Unity-default sky for ambient light and reflections, Full PBR and neutral tone mapping. The sliders move to match. It is a preview only. The TV Chain and the export never see it.'],
    ['Plain light', 'Puts back the grey room and the old sun.'],
    ['Sky', 'What lights the model and shows in its shiny parts. Grey room is the old one. Unity default sky is a blue gradient made in code, so no picture file ships with the app. Your picture uses a Radiance .hdr file you import.'],
    ['Import sky (.hdr)', 'Loads a Radiance .hdr picture (an equirectangular sky, twice as wide as high). The file stays on your PC and is not saved with the texture set. Poly Haven skies (CC0) work.'],
    ['Sky turn', 'Turns the sky round the model. It moves the reflections and the ambient light, so it also shows how a material looks with the light on another side.'],
    ['Show the sky behind', 'Draws the sky as the backdrop. Off keeps the dark grey.'],
    ['View', 'Lit uses the Lighting box. The other choices show one map alone with no light: Colour only, Normal, AO, Roughness, Metal or Emission. A set only lists the maps it has. Unlit and these views are never tone mapped. They show the stored number through the sRGB curve of the screen, so a roughness of 0.5 looks lighter than mid grey.'],
    ['Wireframe on the model', 'Draws every edge of the model over the surface in green. The 2D picture has its own Wireframe button (W) for the UV layout.'],
  ],
};
