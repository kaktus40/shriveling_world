# Registre des Contrats GPU (`gpu-manifest.md`)

Ce document centralise les contrats d'interface entre les shaders (WGSL/GLSL) et le code TypeScript (backends). Il sert de **Source de Vérité unique** pour les bindings GPU.

---

## 1. Philosophie et Format
Chaque pipeline de calcul définit ses besoins en ressources :
- **WebGPU** : Utilise des `@binding(n)` dans les fichiers `.wgsl`.
- **WebGL2** : Utilise des unités de textures (`gl.TEXTUREn`) et des locations d'uniformes.

Les données sont décrites par :
- **Origine** : Module qui produit la donnée.
- **Finalité** : Pipeline qui consomme la donnée.
- **Format** : Structure de données (Buffer, Texture, etc.).

---

## 2. Registre des Pipelines GPU

### A. TPAYS (Préparation des liens)
*Calcul des visibilités de liens (Tpays) obstrués par les frontières.*
| Ressource | Format | Origine | Usage | Index/Unit |
| :--- | :--- | :--- | :--- | :--- |
| `city_data` | `vec4<f32>` | Ingestion | Ray-cast | WGSL:0 / WGL2:0 |
| `contour_meta` | `u32` | GeoJSON | Ray-cast | WGSL:1 / WGL2:1 |
| `contour_nvectors`| `vec4<f32>` | GeoJSON | Ray-cast | WGSL:2 / WGL2:2 |
| `uniforms` | `struct` | Orchestrateur | Ray-cast | WGSL:3 |
| `output_t_pays` | `f32` | Tpays | Raw Cones | WGSL:4 |

### B. STATIC_TOWN (Voisinages spatiaux)
| Ressource | Format | Origine | Usage | Index/Unit |
| :--- | :--- | :--- | :--- | :--- |
| `city_lon_lat` | `vec2<f32>` | Dataset | Selection | WGSL:0 / WGL2:0 |
| `uniforms` | `vec4<f32>` | Pipeline | Selection | WGSL:1 |
| `city_matrices` | `vec4<f32>` | Static Town | Intersections| WGSL:2 |

### C. RAW_CONES (Géométrie brute)
| Ressource | Format | Origine | Usage | Index/Unit |
| :--- | :--- | :--- | :--- | :--- |
| `uniforms` | `struct` | Pipeline | Raw Cones | WGSL:0 |
| `city_matrices` | `vec4<f32>` | Static Town | Raw Cones | WGSL:1 |
| `city_links` | `vec2<f32>` | Tpays | Raw Cones | WGSL:2 |
| `prev/next_link` | `u32` | Tpays | Raw Cones | WGSL:3,4 |
| `raw_rim` | `vec4<f32>` | Raw Cones | Intersections| WGSL:5 |

### D. CONE_INTERSECTIONS (Recouvrements)
| Ressource | Format | Origine | Usage | Index/Unit |
| :--- | :--- | :--- | :--- | :--- |
| `city_matrices` | `vec4<f32>` | Static Town | Intersections| WGSL:0 / WGL2:0 |
| `raw_rim` | `vec4<f32>` | Raw Cones | Intersections| WGSL:1 / WGL2:1 |
| `overlap_candidates`| `u32` | Static Town | Intersections| WGSL:2 / WGL2:2 |
| `overlap_counts` | `u32` | Static Town | Intersections| WGSL:3 / WGL2:3 |
| `uniforms` | `struct` | Pipeline | Intersections| WGSL:4 |
| `t_cones` | `f32` | Intersections | Final Cones | WGSL:5 |

### E. FINAL_CONES (Assemblage géométrie)
| Ressource | Format | Origine | Usage | Index/Unit |
| :--- | :--- | :--- | :--- | :--- |
| `uniforms` | `struct` | Pipeline | Final Cones | WGSL:0 |
| `raw_rim` | `vec4<f32>` | Raw Cones | Final Cones | WGSL:1 |
| `t_pays` | `f32` | Tpays | Final Cones | WGSL:2 |
| `t_cones` | `f32` | Intersections | Final Cones | WGSL:3 |
| `output_geometry` | `vec4<f32>` | Final Cones | Babylon | WGSL:4 |

### F. FINAL_CURVES & FINAL_COUNTRIES
| Ressource | Pipeline | Format | Origine | Usage | Index/Unit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `curve_controls` | Curves | `vec4<f32>` | Precompute | Curves | WGSL:0 |
| `terrain_map` | Countries | `texture` | Assets | Countries | WGSL:2 |

---

## 5. Règles de maintenance
1. **Source de Vérité** : Toute modification des bindings doit passer par la mise à jour de ce document.
2. **Validation statique** : Le script `npm run validate:shaders` compare les indices `@binding(n)` des fichiers WGSL avec ce registre.
3. **Parité** : Les unités WebGL2 (indices de texture) ne sont pas obligées d'être identiques aux index WGSL, mais leur nommage (`..._unit`) doit rester explicite pour éviter toute confusion.
