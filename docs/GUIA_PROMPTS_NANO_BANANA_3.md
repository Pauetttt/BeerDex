# Guía Maestra de Prompts para NANO BANANA 3 — Rediseño Visual AAA de BeerDex (100 Assets)

> **Dirección artística:** *Dark Craft Tavern RPG AAA* — objetos de inventario, marcos, emblemas y cartas coleccionables con realismo físico extremo (PBR), iluminación cinematográfica cálida de bodega artesanal, microtexturas tangibles (metal martillado, latón cepillado, roble curado, cristal tallado con gotas de condensación, espuma densa) y profundidad digna de videojuegos como *Baldur's Gate 3*, *The Witcher 3*, *Diablo IV* o *Hearthstone* (versión fotorrealista). **Cero aspecto cartoon, cero plástico liso, cero texto/letras/marcas de agua.**

---

## 0. Especificaciones Técnicas de Generación y Entrega

| Categoría | Cantidad | Ruta destino en BeerDex | Ratio / Generación | Export final PWA | Regla crítica de composición |
| :--- | ---: | :--- | :--- | :--- | :--- |
| **1. Reliquias** | **16** | `app/assets/relics/<slug>.png` | `1:1` (`1024×1024`) | `512×512` PNG/WebP (`<80 KB`) | Objeto completo en ángulo heroico 3/4 centrado sobre fondo `#090706` (casi negro cálido) con aureola acorde al Tier. |
| **2. Marcos de Avatar** | **20** | `app/assets/frames/<slug>.png` | `1:1` (`1024×1024`) | `512×512` **PNG con canal alfa** (`<90 KB`) | **Fondo exterior y círculo interior central (exactamente 68,5 % del diámetro) 100 % transparentes** para encajar sobre `ProfileIcon` (`outerSize = size * 1.46`). |
| **3. Cartas 3D** | **19** | `app/assets/cards/<slug>.webp` | `2:3` (`768×1152`) | `512×768` WebP (`<90 KB`) | 1 imagen por estilo (se reutiliza en frente y reverso). Marco perimetral esculpido en relieve 3D + **centro oscuro de alto contraste** para no tapar la foto del usuario ni la tipografía. |
| **4. Iconos de Perfil** | **45** | `app/assets/icons-profile/<slug>.png` | `1:1` (`1024×1024`) | `512×512` PNG/WebP (`<70 KB`) | Se recorta en círculo (`35–82 px`): mantener TODO el sujeto dentro de la **zona segura circular central del 72 %** sobre fondo `#0B0807` con viñeta oscura. |

### Reglas universales para NANO BANANA 3 (ya integradas en cada prompt)
- **Prompts en inglés:** NANO BANANA 3 responde con mucha mayor fidelidad de materiales PBR, iluminación y nitidez con descriptores técnicos en inglés. Cada prompt está listo para **copiar y pegar tal cual**.
- **Prohibiciones fijas:** `no text, no letters, no numbers, no logos, no watermark, no cartoon, no plastic look, no flat vector`.
- **Flujo recomendado:**
  1. Genera primero los **4 prompts del Piloto** (1 por categoría) y comprueba iluminación, contraste y encaje.
  2. Cuando te enamore el resultado, genera por tandas: **Reliquias (16) → Marcos (20) → Cartas 3D (19) → Iconos (45)**.
  3. Al guardar las imágenes en las carpetas indicadas, avísame para cablear los **7 marcos nuevos** en `ProfileIcon.tsx`, activar las **19 texturas de Cartas 3D** en `BeerCard.tsx`/`profile.tsx`/`shop.tsx`, aplicar recorte circular exacto a los marcos y optimizar el peso PWA.

---

## 1. Piloto de Validación (Empieza por estos 4)

1. **Piloto Reliquia (Legendaria):** `#R16 relic-royal-crown` (ver Tanda 1).
2. **Piloto Marco:** `#F04 frame-gold-laurel` (ver Tanda 2).
3. **Piloto Carta 3D:** `#C07 card-imperial-gold` (ver Tanda 3).
4. **Piloto Icono:** `#I01 mug-classic` (ver Tanda 4).

---

## 2. Tanda 1 — 16 Reliquias (`app/assets/relics/<slug>.png`)

> **Formato:** `1:1` (`1024×1024`). **Escala visual por Tier:** Mérito (bronce/latón artesanal, luz cálida sobria) → Común (materiales auténticos de taberna, brillo moderado) → Épica (metales preciosos, reflejos dramáticos, polvo dorado sutil) → Legendaria (oro macizo/joyería real, aura volumétrica épica).

### Tier Mérito (Logros — 6)

- **`#R01` — `relic-cap-1900.png` (Chapa Reliquia 1900)**
  > AAA RPG inventory artifact render of an antique 1900s forged brass and aged bronze beer bottle cap relic, deeply embossed ornamental hop wreath relief, realistic micro-scratches and dark patina in the crevices, dramatic warm tavern key light with subtle amber rim light, heroic three-quarter angle floating above an invisible pedestal, centered on a deep obsidian warm dark background #090706, photorealistic PBR materials, Octane render, 8k micro-detail, no text, no numbers, no letters, no watermark, no cartoon.

- **`#R02` — `relic-founder-coaster.png` (Posavasos Fundacional)**
  > AAA RPG inventory artifact render of a historic founder's brewer coaster crafted from thick weathered dark burgundy felt and stitched aged leather rim with an inlaid tarnished brass hop crest in the center, realistic fabric fibers and worn edges, warm candlelight studio lighting with soft amber rim light, heroic three-quarter perspective, centered on deep dark background #090706, photorealistic PBR textures, Unreal Engine 5 cinematic quality, no text, no letters, no watermark, no cartoon.

- **`#R03` — `relic-mini-barrel.png` (Mini Barril Roble)**
  > AAA RPG inventory artifact render of an artisan miniature charred oak beer barrel relic bound with hammered dark iron hoops, brass rivets, and a small carved wooden bung tap with subtle aged beer stains, ultra-detailed wood grain and brushed metal sheen, dramatic warm cellar lighting and amber rim light, heroic three-quarter view, centered on deep dark background #090706, photorealistic PBR materials, 8k game asset, no text, no letters, no watermark, no cartoon.

- **`#R04` — `relic-hop-medal.png` (Medalla del Lúpulo)**
  > AAA RPG inventory artifact render of a ceremonial brewer's honor medal made of antique sculpted gold and brushed bronze, featuring a hyper-detailed 3D hop cone emblem hanging from a short folded deep forest-green silk ribbon with gold embroidery, realistic metal wear and woven fabric texture, warm studio lighting with subtle golden rim light, centered on deep dark background #090706, photorealistic PBR game item, no text, no letters, no watermark, no cartoon.

- **`#R05` — `relic-abbey-chalice.png` (Cáliz de Abadía)**
  > AAA RPG inventory artifact render of a monastic Belgian abbey beer chalice crafted from thick cut crystal glass mounted on a heavy hand-engraved gothic pewter and gilded bronze stem, subtle amber reflection inside the bowl, ornate medieval relief detailing, moody warm cathedral cellar lighting with amber rim glow, centered on deep dark background #090706, photorealistic PBR glass and metal, 8k RPG item, no text, no letters, no watermark, no cartoon.

- **`#R06` — `relic-foam-trophy.png` (Trofeo de Espuma)**
  > AAA RPG inventory artifact render of a prestigious sculpted antique gold beer collector's trophy shaped like an ornate winged tankard overflowing with sculpted gilded metallic foam crests, mounted on a polished dark walnut base with brass trim, rich realistic reflections and fine patina, dramatic warm spotlight and golden rim light, centered on deep dark background #090706, photorealistic PBR 8k game asset, no text, no letters, no watermark, no cartoon.

### Tier Común (La Bodega — 4)

- **`#R07` — `relic-munich-coaster.png` (Posavasos de Múnich)**
  > AAA RPG inventory artifact render of a vintage Bavarian Munich beer hall coaster crafted from carved pewter and enameled royal blue and cream ceramic diamond inlays around a sculpted barley emblem, realistic glaze crazing and brushed metal edges, warm tavern lighting with subtle cool blue rim accent, three-quarter angle, centered on deep dark background #090706, photorealistic PBR textures, 8k game asset, no text, no letters, no watermark, no cartoon.

- **`#R08` — `relic-vintage-opener.png` (Abrebotellas Antiguo)**
  > AAA RPG inventory artifact render of an antique hand-forged wrought iron bottle opener with a turned dark oak wood handle, brass bolster collar, and subtle engraved hop vine motifs along the forged steel head, tactile hammer marks and warm wood oil sheen, dramatic warm studio lighting, heroic diagonal three-quarter pose, centered on deep dark background #090706, photorealistic PBR materials, 8k RPG artifact, no text, no letters, no watermark, no cartoon.

- **`#R09` — `relic-crystal-hop.png` (Lúpulo de Cristal)**
  > AAA RPG inventory artifact render of a hand-carved translucent lead crystal hop cone sculpture with sharp faceted petals, delicate internal light refractions and caustic emerald-amber glints resting on a tiny brushed brass stem, razor-sharp glass realism, dramatic dark studio lighting with subtle cyan and amber rim highlights, centered on deep dark background #090706, photorealistic PBR glass render, 8k, no text, no letters, no watermark, no cartoon.

- **`#R10` — `relic-porcelain-mug.png` (Jarra de Porcelana)**
  > AAA RPG inventory artifact render of an antique collector's German porcelain beer stein with hand-painted cobalt blue floral barley trim, glazed ivory ceramic body, and a hinged sculpted pewter lid with thumb lever, realistic ceramic gloss and subtle metallic reflections, warm tavern lighting, heroic three-quarter angle, centered on deep dark background #090706, photorealistic PBR textures, 8k game asset, no text, no letters, no watermark, no cartoon.

### Tier Épica (La Bodega — 4)

- **`#R11` — `relic-platinum-cap.png` (Chapa de Platino)**
  > AAA RPG epic inventory artifact render of a rare mastercrafted solid platinum bottle cap relic, mirror-brushed silver-white metal with intricate diamond-cut filigree and a central faceted sapphire gem inlay, razor-sharp crimped edges, dramatic cool silver and subtle violet rim lighting with faint floating specular dust motes, heroic three-quarter angle, centered on deep dark background #090706, photorealistic PBR jewelry quality, 8k, no text, no letters, no watermark, no cartoon.

- **`#R12` — `relic-bronze-tap.png` (Grifo de Bronce)**
  > AAA RPG epic inventory artifact render of a century-old grand brewery draft beer tap handle crafted from heavy cast bronze, polished brass valves, and a carved dark walnut grip topped with an ornate sculpted hop finial, rich metallic patina and subtle amber specular glow, dramatic studio lighting with warm copper rim light, heroic three-quarter angle, centered on deep dark background #090706, photorealistic PBR 8k game artifact, no text, no letters, no watermark, no cartoon.

- **`#R13` — `relic-bodega-key.png` (Llave de La Bodega)**
  > AAA RPG epic inventory artifact render of an ornate master vault skeleton key forged from solid antique gold and blackened steel, the bow sculpted into twin intertwined barley stalks and a crowned hop crest, intricate warded teeth, subtle magical warm amber glint along the gold edges, dramatic dark cellar lighting with floating golden dust motes, heroic diagonal pose, centered on deep dark background #090706, photorealistic PBR 8k, no text, no letters, no watermark, no cartoon.

- **`#R14` — `relic-collector-barrel.png` (Barril de Coleccionista)**
  > AAA RPG epic inventory artifact render of an opulent master collector's reserve oak cask relic with deep lacquered dark mahogany staves, heavy engraved gilded brass hoops, ornate corner clasps, and a jeweled brass spigot tap, subtle glowing amber light leaking from the precision joints, dramatic warm studio key light and royal violet-gold rim accent, three-quarter view, centered on deep dark background #090706, photorealistic PBR 8k game artifact, no text, no letters, no watermark, no cartoon.

### Tier Legendaria (La Bodega — 2)

- **`#R15` — `relic-solid-gold-hop.png` (Lúpulo de Oro Macizo)**
  > AAA RPG legendary inventory artifact render of a breathtaking solid 24-karat sculpted gold hop cone jewel, every overlapping bract finely chiseled with micro-filigree and inlaid with tiny glowing amber gemstones, radiating a subtle warm volumetric golden aura and floating ember sparkles, dramatic cinematic museum lighting, heroic three-quarter angle, centered on deep dark background #090706, ultra-photorealistic PBR gold shader, 8k masterpiece, no text, no letters, no watermark, no cartoon.

- **`#R16` — `relic-royal-crown.png` (Corona Real Cervecera)** *(Piloto Reliquia)*
  > AAA RPG legendary inventory artifact render of a majestic sovereign brewer's royal crown forged from hammered 24k antique gold and dark burnished bronze, adorned with sculpted golden barley spikes, filigree hop leaves, deep crimson velvet inner cap, and faceted amber and ruby gemstones, subtle radiant golden rim light and faint floating gold dust motes, heroic three-quarter angle, centered on deep dark background #090706, ultra-photorealistic PBR jewelry render, 8k masterpiece, no text, no letters, no watermark, no cartoon.

---

## 3. Tanda 2 — 20 Marcos de Avatar (`app/assets/frames/<slug>.png`)

> **Formato:** `1:1` (`1024×1024`), **PNG con fondo transparente**.
> **Regla crítica:** Todos los prompts exigen un **anillo circular perfectamente simétrico visto de frente (flat orthographic front view)** con el **exterior y el círculo interior central (~68,5 % de diámetro) completamente vacíos/transparentes** para encajar sobre el avatar circular de `ProfileIcon.tsx`.

- **`#F01` — `frame-default.png` (Marco Estándar)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, perfectly centered ring with empty transparent inner circle (68 percent diameter) and fully transparent outside background, refined brushed antique gold beveled metal ring with subtle hammered edge texture and four tiny brass studs at cardinal points, photorealistic PBR metallic finish, warm soft key light, 8k game UI asset, no portrait inside, no text, no watermark, no cartoon.

- **`#F02` — `frame-bronze-classic.png` (Marco Bronce Clásico)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, forged double-beveled antique bronze ring with darkened patina grooves, small riveted brass clasps and subtle embossed barley beading, photorealistic PBR cast bronze metal, warm tavern rim lighting, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F03` — `frame-platinum-imperial.png` (Marco Platino Imperial)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, sleek double-layered forged platinum and brushed silver armor ring with chiseled geometric bevels and subtle engraved filigree inlays, cool crisp metallic specular highlights, photorealistic PBR platinum finish, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F04` — `frame-gold-laurel.png` (Marco Laurel Dorado)** *(Piloto Marco)*
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, sculpted 24k antique gold laurel wreath intertwined with delicate golden hop leaves wrapping a solid beveled gold inner bezel, tied at the bottom with a tiny gilded crest clasp, photorealistic PBR sculpted metal with rich warm highlights, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F05` — `frame-overflow-foam.png` (Marco Espuma Desbordante)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, brushed golden-amber beer glass metallic ring partially draped along the upper arc with ultra-realistic dense creamy beer foam bubbles, micro-foam texture and tiny glistening golden condensation droplets, warm studio lighting, photorealistic PBR render, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F06` — `frame-gold-compass.png` (Marco Brújula Dorada)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, antique nautical astrolabe and brass compass bezel ring with four sharp sculpted golden compass rose pointers at north south east west, fine engraved degree tick marks, weathered gold patina, photorealistic PBR brass, 8k game UI asset, no portrait inside, no text, no letters, no watermark.

- **`#F07` — `frame-ruby.png` (Marco Rubí)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, dark forged gunmetal and antique gold gothic filigree ring set with faceted deep crimson ruby gemstones around the circumference, rich internal red crystal glow and crisp metallic reflections, photorealistic PBR jewelry render, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F08` — `frame-oak-barrel.png` (Marco Madera de Barril)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, carved ring made of aged curved oak barrel staves bound by hammered blackened iron bands and domed iron rivets, hyper-realistic dark wood grain and forged iron texture, warm cellar lighting, photorealistic PBR 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F09` — `frame-toasted-copper.png` (Marco Cobre Tostado)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, hand-hammered artisanal brewery copper kettle ring with warm reddish-bronze metallic luster, riveted copper flange plates and subtle heat-toasted patina gradients, photorealistic PBR copper shader, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F10` — `frame-night-slate.png` (Marco Pizarra Nocturna)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, chiseled dark charcoal slate stone ring with natural mineral texture, framed by razor-thin inlaid antique gold trim lines and subtle corner brass pins, moody warm highlights, photorealistic PBR stone and gold, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F11` — `frame-ice-frost.png` (Marco Hielo y Escarcha)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, frosted glacial silver metal ring encrusted with jagged translucent ice crystals, frozen condensation droplets and subtle pale cyan frost shimmer, realistic refractive ice PBR shaders, crisp cold highlights, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F12` — `frame-neon-amber.png` (Marco Neón Ámbar)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, dark matte brushed steel industrial pub frame housing a glowing warm golden-amber glass neon tube ring with realistic metal mounting clips and subtle amber light bloom onto the steel, photorealistic PBR glass and metal, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F13` — `frame-diamond-brew.png` (Marco Diamante Cervecero)**
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, luxury high-fantasy crown ring crafted from polished platinum encrusted with brilliant-cut diamonds and iridescent crystal facets casting subtle cyan and magenta prismatic light glints, photorealistic PBR jewelry render, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F14` — `frame-tavern-wood.png` (Marco Madera de Taberna)** *(Nuevo PNG)*
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, sturdy tavern bar carved dark walnut wood ring reinforced with ornate brass corner brackets, golden studs and small carved hop leaf reliefs, rich varnished wood grain and warm brass sheen, photorealistic PBR 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F15` — `frame-royal-gold.png` (Marco Oro Real)** *(Nuevo PNG)*
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, regal sovereign 24k gold circular crown frame topped with a miniature royal golden diadem crest and flanked by sculpted golden barley filigree, deep shadow engravings and warm radiant highlights, photorealistic PBR gold, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F16` — `frame-royal-crystal.png` (Marco Cristal Real)** *(Nuevo PNG)*
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, faceted royal ice-blue crystal ring set inside delicate sculpted silver-platinum prongs with symmetrical crystalline spires along the outer edge, realistic internal crystal refraction and cold specular gleam, photorealistic PBR 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F17` — `frame-liquid-fire.png` (Marco Fuego Líquido)** *(Nuevo PNG)*
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, charred obsidian and forged blackened iron ring cracked with glowing molten magma veins and subtle realistic curling amber-orange flames licking the outer rim, flying embers, dramatic fiery glow, photorealistic PBR 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F18` — `frame-supreme-relic.png` (Marco Reliquia Suprema)** *(Nuevo PNG)*
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, grand ceremonial relic bezel made of antique gold and arcane royal amethyst gems, intricate cathedral filigree, glowing golden runes-like abstract geometric engravings without letters, regal gold and purple light sheen, photorealistic PBR 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F19` — `frame-golden-phoenix.png` (Marco Fénix Dorado)** *(Nuevo PNG)*
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, sculpted antique gold ring embraced by symmetrical layered metallic phoenix wing feathers wrapping upward around both sides, glowing warm fiery amber tips and delicate golden ember sparks, photorealistic PBR sculpted metal, 8k game UI asset, no portrait inside, no text, no watermark.

- **`#F20` — `frame-year-crown.png` (Marco Corona del Año)** *(Nuevo PNG)*
  > AAA RPG circular portrait avatar frame ring, strictly flat orthographic front view, empty transparent inner circle (68 percent diameter) and transparent background, festive sovereign gold laurel and woven hop crown ring studded with twelve tiny faceted star-cut rose-gold and champagne gemstones marking twelve months, intricate metalwork and warm celebratory gleam, photorealistic PBR 8k game UI asset, no portrait inside, no text, no watermark.

---

## 4. Tanda 3 — 19 Cartas 3D (`app/assets/cards/<slug>.webp`)

> **Formato:** `2:3` vertical (`768×1152`), 1 imagen por estilo (se reutiliza en anverso y reverso).
> **Regla crítica:** Vista estrictamente frontal (`flat front view, straight vertical rectangle`). Borde exterior esculpido en relieve 3D con esquinas ornamentales + **panel interior oscuro, limpio y uniforme** para que la foto de la cerveza y el texto blanco/dorado de `BeerCard.tsx` se lean perfectos.

- **`#C01` — `card-classic-amber.webp` (Carta Clásica Ámbar)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, sculpted antique brass and warm dark amber metal outer border with subtle embossed hop corner clasps, deep dark smoked espresso-brown textured leather center panel with very faint vignette for high text legibility, photorealistic PBR metal and leather, warm tavern lighting, 8k game card UI, completely empty center, no text, no numbers, no logos, no watermark.

- **`#C02` — `card-aged-wood.webp` (Madera Envejecida)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, carved aged oak cellar wood border with hammered bronze corner rivets and recessed wood moldings, very dark rich roasted walnut woodgrain center panel keeping clean high contrast for UI overlay, photorealistic PBR wood and bronze, warm candlelight reflections, 8k game card UI, empty center, no text, no watermark.

- **`#C03` — `card-tavern-slate.webp` (Pizarra de Taberna)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, chiseled dark tavern slate stone outer frame with thin brushed silver-pewter trim lines and wrought iron corner brackets, clean deep matte charcoal slate center surface with subtle fine mineral texture, photorealistic PBR stone and metal, 8k game card UI, empty center, no text, no watermark.

- **`#C04` — `card-cut-crystal.webp` (Cristal Tallado)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, sculpted glacial cut crystal and polished silver beveled outer border with sharp geometric ice facets at the corners, deep dark midnight-navy frosted glass center panel with subtle cool refraction only near the edges, photorealistic PBR crystal and silver, 8k game card UI, empty center, no text, no watermark.

- **`#C05` — `card-night-obsidian.webp` (Obsidiana Nocturna)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, sharp volcanic black obsidian stone border edged with thin glowing amethyst-violet metallic filigree and gothic silver-purple corner spikes, deep velvety obsidian-black center panel with minimal dark texture, photorealistic PBR stone and metal, 8k game card UI, empty center, no text, no watermark.

- **`#C06` — `card-classic-parchment.webp` (Pergamino Clásico)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, monastic illuminated manuscript border made of aged gilded bronze filigree and embossed leather corner clasps, dark smoked sepia-brown aged parchment center panel keeping dark contrast for white text readability, subtle antique grain, photorealistic PBR 8k game card UI, empty center, no text, no letters, no watermark.

- **`#C07` — `card-imperial-gold.webp` (Oro Imperial)** *(Piloto Carta 3D)*
  > AAA legendary collectible trading card template background, strictly flat front view vertical 2:3 rectangle, opulent hand-chiseled 24k imperial gold sculpted frame with intricate royal barley and hop reliefs, crown-inspired gilded corner flourishes, deep rich dark espresso-gold satin center panel with faint damask sheen for crisp UI readability, photorealistic PBR gold metal, dramatic museum lighting, 8k masterpiece game card UI, empty center, no text, no watermark.

- **`#C08` — `card-industrial-copper.webp` (Cobre Industrial)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, riveted heavy brewery copper kettle outer frame with brushed copper plates, tiny brass pressure bolts at the corners and warm metallic sheen, deep dark oxidized bronze-brown matte metal center panel, photorealistic PBR copper shader, 8k game card UI, empty center, no text, no watermark.

- **`#C09` — `card-oktoberfest.webp` (Estilo Oktoberfest)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, ornate Bavarian festival gilded gold and hammered pewter outer frame inlaid along the thin edge with subtle dark royal-blue and silver ceramic lozenge accents, deep dark midnight Bavarian blue textured center panel for crisp readability, photorealistic PBR metal and enamel, 8k game card UI, empty center, no text, no watermark.

- **`#C10` — `card-white-marble.webp` (Mármol Blanco)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, polished luxury dark-veined ivory and pearl marble beveled frame edged with delicate inlaid 24k gold trim lines, deep dark charcoal-taupe polished stone center panel with subtle gold-veined edges for bright UI contrast, photorealistic PBR marble and gold, 8k game card UI, empty center, no text, no watermark.

- **`#C11` — `card-night-neon.webp` (Neón Nocturno)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, sleek matte blackened steel frame bordered by a razor-thin glowing emerald-cyan glass neon light strip held by tiny brushed metal brackets, deep dark teal-black carbon center surface with subtle edge glow, photorealistic PBR glass and steel, 8k game card UI, empty center, no text, no watermark.

- **`#C12` — `card-golden-reserve.webp` (Edición Reserva Dorada)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, luxury grand reserve champagne-gold beveled metallic frame with fine guilloche engraving and tiny diamond-cut corner studs, deep dark black-brown velvet center panel with subtle champagne gold edge shimmer, photorealistic PBR luxury metal and velvet, 8k game card UI, empty center, no text, no watermark.

- **`#C13` — `card-royal-banner.webp` (Estandarte Real)**
  > AAA epic collectible trading card template background, strictly flat front view vertical 2:3 rectangle, regal medieval tavern guild frame of heavy sculpted antique gold filigree with crimson ruby corner cabochons, deep dark blood-crimson crushed velvet center panel with subtle woven sheen for crisp white text contrast, photorealistic PBR gold and velvet, 8k game card UI, empty center, no text, no watermark.

- **`#C14` — `card-malt-crystal.webp` (Cristal de Malta)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, faceted translucent golden-amber malt crystal outer border mounted in burnished antique gold brackets, deep dark smoked amber-brown frosted crystal center panel with delicate warm edge refractions, photorealistic PBR crystal and gold, 8k game card UI, empty center, no text, no watermark.

- **`#C15` — `card-brushed-steel.webp` (Acero Cepillado)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, precision-milled brushed stainless steel and titanium outer armor frame with machined bevels, micro-screws at corners and crisp cold silver highlights, deep dark gunmetal brushed steel center panel, photorealistic PBR machined metal, 8k game card UI, empty center, no text, no watermark.

- **`#C16` — `card-toasted-amber.webp` (Ámbar Tostado)**
  > AAA collectible trading card template background, strictly flat front view vertical 2:3 rectangle, forged toasted copper and molten amber-resin inlaid frame with warm caramelized metallic bevels and sculpted barley corner accents, deep dark roasted-caramel leather center panel, photorealistic PBR metal and amber resin, 8k game card UI, empty center, no text, no watermark.

- **`#C17` — `card-golden-atlas.webp` (Mapamundi Dorado)**
  > AAA epic collectible trading card template background, strictly flat front view vertical 2:3 rectangle, antique cartographer's brass astrolabe border with delicate compass-rose corner ornaments and engraved meridian ticks, deep dark ocean-teal slate center panel with very faint muted antique nautical grid lines near the edges, photorealistic PBR brass and slate, 8k game card UI, empty center, no text, no letters, no watermark.

- **`#C18` — `card-forged-platinum.webp` (Platino Forjado)**
  > AAA legendary collectible trading card template background, strictly flat front view vertical 2:3 rectangle, ancestral master-forged platinum and Damascus steel sculpted border with razor-sharp layered metallic filigree and radiant cold silver bevels, deep dark obsidian-indigo satin steel center panel, photorealistic PBR platinum shader, 8k game card UI, empty center, no text, no watermark.

- **`#C19` — `card-royal-league.webp` (Liga Real)**
  > AAA epic collectible trading card template background, strictly flat front view vertical 2:3 rectangle, heraldic sovereign crest frame crafted from burnished antique gold and royal imperial purple enamel inlays with ornate crown-styled corner clasps, deep dark royal-violet velvet center panel with high readability, photorealistic PBR gold and velvet, 8k game card UI, empty center, no text, no watermark.

---

## 5. Tanda 4 — 45 Iconos de Perfil (`app/assets/icons-profile/<slug>.png`)

> **Formato:** `1:1` (`1024×1024`). **Regla crítica:** Se muestran recortados en círculo (`35–82 px`). Cada prompt incluye **`centered inside inner 70% circular safe zone`** sobre fondo oscuro `#0B0807` con viñeta suave para que nunca se corte ningún detalle al recortar en círculo.

### Por defecto (5)

- **`#I01` — `mug-classic.png` (Jarra Clásica)** *(Piloto Icono)*
  > AAA RPG avatar emblem render of a heavy dimpled glass tavern beer mug filled with glowing golden lager and thick realistic creamy foam head, glistening cold condensation droplets, dramatic warm tavern key light and amber rim light, centered inside inner 70% circular safe zone on a deep dark radial vignette background #0B0807, photorealistic PBR glass and liquid, 8k game icon, no text, no watermark, no cartoon.

- **`#I02` — `hop-gold.png` (Lúpulo Dorado)**
  > AAA RPG avatar emblem render of a lush sculptural golden-amber hop cone intertwined with two realistic dewy metallic-gold hop leaves, crisp botanical texture and specular gold reflections, warm dramatic lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no watermark, no cartoon.

- **`#I03` — `bottle-retro.png` (Botellín Retro)**
  > AAA RPG avatar emblem render of a classic vintage amber glass beer bottle with a crimped tarnished brass cap and blank aged textured cream paper label (strictly no text), cold condensation droplets glistening on the glass, dramatic warm bar lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no letters, no watermark.

- **`#I04` — `can-craft.png` (Lata Craft)**
  > AAA RPG avatar emblem render of a sleek brushed matte-black and copper artisanal craft beer aluminum can with realistic cold water droplets and metallic pull-tab top, subtle abstract embossed golden hop silhouette (no text), dramatic warm rim light, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR metal 8k game icon, no text, no letters, no watermark.

- **`#I05` — `cap-vintage.png` (Chapa Vintage)**
  > AAA RPG avatar emblem render of a heavily detailed vintage crimped antique brass beer bottle cap angled slightly in 3/4 view, embossed radial ridges and realistic worn patina, warm golden spotlight and crisp metal sheen, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR metal 8k game icon, no text, no letters, no watermark.

### Logros originales (18)

- **`#I06` — `sommelier.png` (Sommelier del Lúpulo)**
  > AAA RPG avatar emblem render of an elegant crystal tulip beer tasting glass filled with rich amber ale, swirling golden aroma wisps and a crisp brass sommelier tasting pin beside its stem, warm moody candlelight, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR crystal 8k game icon, no text, no watermark.

- **`#I07` — `crown-hop.png` (Corona del Lúpulo)**
  > AAA RPG avatar emblem render of a regal medieval forged gold crown woven with emerald-tinted sculpted hop cones and tiny amber jewels, intricate hammered metalwork, dramatic warm spotlight, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR jewelry 8k game icon, no text, no watermark.

- **`#I08` — `shield-house.png` (Escudo Cervecero)**
  > AAA RPG avatar emblem render of a battle-worn medieval heraldic kite shield made of dark hammered iron and antique gold trim, embossed with crossed barley sheaves and a central sculpted hop crest, warm forge rim light, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR armor 8k game icon, no text, no watermark.

- **`#I09` — `scepter-malt.png` (Cetro de Malta)**
  > AAA RPG avatar emblem render of a royal brewer's ceremonial scepter head crafted from antique gold and sculpted golden barley ears cradling a glowing faceted amber orb, dramatic warm lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR gold and crystal 8k game icon, no text, no watermark.

- **`#I10` — `can-gold.png` (Lata de Oro)**
  > AAA RPG avatar emblem render of an opulent solid 24k brushed gold beer can gleaming with icy condensation beads and subtle engraved royal filigree bands, warm radiant rim light, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR gold metal 8k game icon, no text, no letters, no watermark.

- **`#I11` — `bottle-master.png` (Botellín Maestro)**
  > AAA RPG avatar emblem render of a prestige master-brewer dark emerald-amber glass bottle sealed with deep crimson wax drip over the neck and golden wire cage, glistening condensation droplets, moody cellar lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR glass and wax 8k game icon, no text, no watermark.

- **`#I12` — `cheers-squad.png` (Brindis Épico)**
  > AAA RPG avatar emblem render of two heavy crystal beer tankards clinking together mid-toast at an epic dynamic angle, golden beer splashing with micro-droplets and sparkling amber light burst at impact, warm tavern lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR glass and liquid 8k game icon, no text, no watermark.

- **`#I13` — `beerdex-gold.png` (Cáliz Dorado BeerDex)**
  > AAA RPG legendary avatar emblem render of a mythic sculpted 24k gold ceremonial brewer's chalice overflowing with radiant liquid amber light and surrounded by delicate floating golden sparks, intricate hop filigree, dramatic volumetric rim lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR masterpiece 8k game icon, no text, no watermark.

- **`#I14` — `barrel-imperial.png` (Barril Imperial)**
  > AAA RPG avatar emblem render of an imperial dark charred oak beer cask bound with ornate gilded gold bands and an imperial brass crown clasp on the front, dramatic warm cellar lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR wood and gold 8k game icon, no text, no watermark.

- **`#I15` — `chalice-platinum.png` (Cáliz de Platino)**
  > AAA RPG avatar emblem render of a mastercrafted forged platinum gothic beer chalice with razor-sharp filigree stem and icy blue-silver specular reflections, crisp cool rim lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR platinum 8k game icon, no text, no watermark.

- **`#I16` — `emblem-supreme.png` (Emblema Supremo)**
  > AAA RPG avatar emblem render of a grand layered heraldic medallion crafted from 24k gold, obsidian enamel and winged golden barley crests with a glowing faceted amber diamond at the center, dramatic lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR jewelry 8k game icon, no text, no watermark.

- **`#I17` — `beer-throne.png` (Trono Cervecero)**
  > AAA RPG avatar emblem render of an imposing miniature medieval brewer's throne carved from dark oak and hammered gold, adorned with sculpted hop armrests and a crimson velvet cushion, dramatic warm spotlight, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no watermark.

- **`#I18` — `hop-compass.png` (Brújula del Lúpulo)**
  > AAA RPG avatar emblem render of an antique brass explorer's pocket compass open at a heroic angle with a finely sculpted golden hop needle pointing north over a dark obsidian dial (no letters), warm candlelight reflections, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR brass 8k game icon, no text, no letters, no watermark.

- **`#I19` — `can-legendary.png` (Lata Legendaria)**
  > AAA RPG legendary avatar emblem render of a mythical forged Damascus-steel and molten-gold craft beer can radiating subtle glowing amber energy fissures and frost droplets, dramatic heroic rim light, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR metal 8k game icon, no text, no letters, no watermark.

- **`#I20` — `giant-mug.png` (Jarra Gigante)**
  > AAA RPG avatar emblem render of an oversized heroic Bavarian glass Maß tankard banded with antique brass rings, brimming with glowing amber beer and a towering frothy foam crown, icy condensation, warm tavern light, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no watermark.

- **`#I21` — `toasted-barley.png` (Espiga Tostada)**
  > AAA RPG avatar emblem render of a lush bundle of sun-roasted golden-copper barley stalks tied with an antique bronze ribbon, warm ember-like backlit highlights on the crisp awn bristles, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR botanical macro 8k game icon, no text, no watermark.

- **`#I22` — `beer-sun.png` (Sol Cervecero)**
  > AAA RPG avatar emblem render of an ornate celestial antique gold sunburst medallion with sculpted golden rays alternating with barley spikes around a glowing molten amber crystal core, warm radiant bloom, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR gold and amber 8k game icon, no text, no watermark.

- **`#I23` — `eternal-flame.png` (Llama Eterna)**
  > AAA RPG avatar emblem render of a wrought-bronze brewer's brazier bowl holding a vivid hyper-realistic twisting golden-amber flame with rising glowing sparks and embers, dramatic chiaroscuro warm lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR fire and bronze 8k game icon, no text, no watermark.

### La Bodega (14)

- **`#I24` — `shop-oak-barrel.png` (Barril de Roble)**
  > AAA RPG avatar emblem render of a rustic hand-coopered French oak beer barrel with darkened weathered iron hoops and subtle wood grain knots, warm cellar spotlight, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR wood and iron 8k game icon, no text, no watermark.

- **`#I25` — `shop-gold-tap.png` (Grifo Dorado)**
  > AAA RPG avatar emblem render of a gleaming polished brass and 24k gold beer draft faucet pouring a glistening ribbon of golden amber beer with tiny sparkles, dramatic warm tavern lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR metal and liquid 8k game icon, no text, no watermark.

- **`#I26` — `shop-coaster-retro.png` (Posavasos Vintage)**
  > AAA RPG avatar emblem render of a round embossed vintage leather and aged brass tavern beer coaster with ornate hop wreath border (no text), angled in 3/4 view with warm rim highlights, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR leather and brass 8k game icon, no text, no letters, no watermark.

- **`#I27` — `shop-bavarian-boot.png` (Bota Bávara)**
  > AAA RPG avatar emblem render of a realistic traditional German crystal glass beer boot (Stiefel) filled with sparkling golden pilsner and dense creamy foam head, glistening condensation droplets, warm tavern lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR glass 8k game icon, no text, no watermark.

- **`#I28` — `shop-copper-kettle.png` (Tanque de Cobre)**
  > AAA RPG avatar emblem render of a gleaming hand-hammered copper brewery mash tun kettle with brass dome, riveted pipes and warm glowing reflections, dramatic industrial cellar lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR copper 8k game icon, no text, no watermark.

- **`#I29` — `shop-neon-hop.png` (Lúpulo Neón)**
  > AAA RPG avatar emblem render of a realistic bent glass neon tube sign shaped like a glowing emerald-green and warm amber hop cone mounted on dark brushed metal backing, subtle glass reflections and realistic neon bloom, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no watermark.

- **`#I30` — `shop-hop-skull.png` (Calavera Lupulada)**
  > AAA RPG avatar emblem render of a sculpted antique silver and aged ivory skull crowned with lush realistic green-gold hop cones and crossed golden barley stalks behind it, dramatic moody tavern lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no watermark.

- **`#I31` — `shop-craft-still.png` (Alambique Artesanal)**
  > AAA RPG avatar emblem render of an intricate miniature artisanal hammered copper alembic still with coiled condenser tubes, brass pressure gauge (no numbers) and warm gleaming patina, dramatic cellar lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR copper 8k game icon, no text, no numbers, no watermark.

- **`#I32` — `shop-brew-bear.png` (Oso Cervecero)**
  > AAA RPG character portrait avatar render of a noble charismatic grizzly bear tavern brewer wearing a weathered leather apron and holding a frothy oak-and-brass beer tankard, ultra-realistic fur detail, warm dramatic tavern candlelight and amber rim light, bust portrait centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic AAA RPG portrait, 8k, no text, no watermark, no cartoon.

- **`#I33` — `shop-tavern-cat.png` (Gato de Taberna)**
  > AAA RPG character portrait avatar render of a clever aristocratic ginger tabby tavern cat wearing a tiny embroidered velvet brewer's vest and brass medallion, perched beside a miniature frothy beer mug, ultra-detailed realistic fur and expressive amber eyes, warm candlelight rim glow, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic AAA RPG portrait, 8k, no text, no watermark, no cartoon.

- **`#I34` — `shop-night-owl.png` (Búho Nocturno)**
  > AAA RPG character portrait avatar render of a wise majestic great horned owl wearing antique brass brewer's spectacles perched on a carved oak cask rim, ultra-detailed realistic feathers and piercing golden eyes, moody warm lantern rim light, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic AAA RPG portrait, 8k, no text, no watermark, no cartoon.

- **`#I35` — `shop-brew-monk.png` (Monje Maestro)**
  > AAA RPG character portrait avatar render of a wise bearded medieval Belgian Trappist master brewer monk in a textured dark brown wool robe holding up a glowing crystal abbey beer chalice, realistic skin wrinkles and warm abbey candlelight, bust portrait centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic AAA RPG portrait, 8k, no text, no watermark, no cartoon.

- **`#I36` — `shop-viking-horn.png` (Jarra Vikinga)**
  > AAA RPG avatar emblem render of a richly carved Norse Viking drinking horn crafted from dark polished ox horn with intricate Nordic silver and antique gold rim bands, brimming with creamy amber mead-beer foam, dramatic firelight glow, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no watermark.

- **`#I37` — `shop-foam-captain.png` (Capitán de la Espuma)**
  > AAA RPG character portrait avatar render of a grizzled legendary sea captain brewer with a weathered salt-and-pepper beard, dark embroidered naval bicorne hat with a golden hop pin, raising a heavy brass-bound beer tankard, dramatic warm lantern lighting, bust portrait centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic AAA RPG portrait, 8k, no text, no watermark, no cartoon.

### Tabernas y Hermandad (1)

- **`#I38` — `tavern-brotherhood.png` (Jarra de la Hermandad)**
  > AAA RPG avatar emblem render of a grand ceremonial guild oak-and-gold brotherhood tankard flanked by two crossed forged brass keys and glowing warm amber beer foam, heroic tavern guild crest vibe, dramatic warm spotlight, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no watermark.

### Nuevos logros 200 (7)

- **`#I39` — `corona-imperial.png` (Corona Imperial)**
  > AAA RPG avatar emblem render of a grand imperial arched sovereign crown forged in 24k antique gold and dark crimson velvet, topped with a faceted golden hop finial and inlaid amber gems, dramatic museum lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR jewelry 8k game icon, no text, no watermark.

- **`#I40` — `lupulo-artesanal.png` (Lúpulo Artesanal)**
  > AAA RPG avatar emblem render of an ultra-realistic fresh botanical green craft hop cone glistening with golden lupulin pollen dust and morning dew drops, resting against crossed aged copper brewer's twigs, dramatic macro warm rim lighting, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no watermark.

- **`#I41` — `espiga-real.png` (Espiga Real)**
  > AAA RPG avatar emblem render of a majestic royal golden wheat and barley crest sculpted in polished 24k gold and warm pearl enamel, glowing subtle golden aura, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR jewelry 8k game icon, no text, no watermark.

- **`#I42` — `toro-espiga.png` (Toro y Espiga)**
  > AAA RPG avatar emblem render of a powerful Iberian heraldic forged bronze and antique gold bull head medallion framed symmetrically by sculpted golden barley ears, fierce sculpted realism, warm amber forge rim light, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR metal 8k game icon, no text, no watermark.

- **`#I43` — `cofre-chapas.png` (Cofre de Chapas)**
  > AAA RPG avatar emblem render of an open heavy oak and iron-bound pirate-style treasure chest overflowing with gleaming antique gold, copper and silver beer bottle caps (chapas) radiating warm golden light, dramatic cellar spotlight, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no watermark.

- **`#I44` — `codice-antiguo.png` (Códice Antiguo)**
  > AAA RPG avatar emblem render of an ancient leather-bound brewer's grimoire codex with heavy embossed brass corner clasps, antique gold hop crest on the dark weathered cover and glowing warm amber edges of parchment pages, dramatic candlelight, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR 8k game icon, no text, no letters, no watermark.

- **`#I45` — `tridente-dorado.png` (Tridente Dorado)**
  > AAA RPG avatar emblem render of an ornate ceremonial forged 24k gold trident head entwined with sculpted hop vines and shimmering amber crystal inlays, heroic symmetrical pose, dramatic warm spotlight and golden sparks, centered inside inner 70% circular safe zone on deep dark vignette background #0B0807, photorealistic PBR metal 8k game icon, no text, no watermark.
