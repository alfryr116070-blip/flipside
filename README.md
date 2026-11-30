# Flipside（翻面）

**A 1v1 browser FPS in a city folded in half. Press Shift to fall into the city hanging over your head.**

Made for [GitHub Game Off 2026](https://itch.io/jam/game-off-2026), theme **SHIFT**.

▶ **Play in your browser:** on itch.io (link added once the jam page is up).

![Flipside](docs/shot2.jpg)

## The idea

The city has been folded in two. Its other half, the Dome, hangs upside down 34 m above the street you are standing on, the Underside. Press **Shift** and gravity flips: you fall up toward the other city. While you fall you are an iron ball. Land on your opponent and they are crushed instantly; the impact sends out a shockwave.

How SHIFT shows up in the game:
- **The Shift key** is the core move. It flips you to the other side of the city.
- **Gravity shifts.** Up and down swap every time someone flips, so fights happen above and below you, not just in front.
- **The city shifts.** The first shift comes 10 seconds into a round, then one every 26 seconds. Buildings rise and sink, and the routes change with them.

![Menu](docs/shot1.jpg)

## How to play

Knock your opponent down 3, 5 or 10 times (you pick) before they do it to you. You fight a bot. Choose your hero, your gun and the bot's difficulty in the menu.

- Stop before you shoot. The first shot is the most accurate; firing on the move spreads wide.
- Flip has a short cooldown. Use it to escape, to change floors, or to drop on someone from above.
- Courier slides when you crouch at full sprint. Firecracker double-jumps in midair.

## Controls

| Action | Key |
|---|---|
| Move | W A S D |
| Jump | Space |
| **Flip** | **Shift** |
| Fire / Aim | Left click / Right click |
| Reload | R |
| Primary / Pistol / Previous weapon | 1 / 2 / Q (or scroll) |
| Walk quietly (hold) | Z |
| Crouch (hold) | C |
| First / third person | V |
| Sensitivity down / up | [ / ] |

All keys can be rebound in Settings. The game is in English, 中文, 日本語, 한국어 and Français.

![The city is shifting](docs/shot3.jpg)

## Run it locally

There is no build step. Serve the folder with any static file server and open it in Chrome, Edge or Firefox:

```
python3 -m http.server 8000
# then open http://localhost:8000
```

Opening `index.html` straight from disk will not work, because the browser blocks module scripts on `file://`.

## How it is built

- Plain JavaScript and [three.js](https://threejs.org/) r170 (included in `lib/three/`). No engine, no bundler.
- `index.html` holds the game: movement, gravity flip, shooting, bot AI, the shifting city, UI and audio.
- `models_core.js`, `models_guns.js`, `chars/*.js`, `fptarms.js`: 3D models (GLB, base64-encoded so the game runs from a static host).
- `tex.js`: textures. `anim.js`: animation and weapon stance data. `sfx.js`: sound effects. `vo_en.js`: voice lines. `music/`: soundtrack. `i18n.js`: the five languages.
- The city layout, buildings and cover are generated in code. The city ambience (traffic rumble, wind, neon hum) is synthesized live with the Web Audio API. The in-match music is two tracks, one per city, that crossfade every time you flip.

## Credits and licenses

| What | Source | License |
|---|---|---|
| Gunshots | The Free Firearm Sound Library (OpenGameArt) | CC0 |
| Footsteps, impacts, shells, reload mechanics | Kenney, Impact Sounds | CC0 |
| Bullet whiz, city ambience | Synthesized in code | Ours |
| Soundtrack (6 tracks) and the English voice lines of Shade and Bulwark | Generated with Suno from our own prompts and scripts, then cut, looped and mixed by us | Generated on a paid Suno plan |
| three.js | three.js authors | MIT (`lib/three/LICENSE`) |
| Fonts | Noto Sans SC, Saira Condensed, and others via Google Fonts | SIL Open Font License |
| Characters, guns, first-person arms, props | Generated with Tripo from our own concept art, then rigged, cleaned and animated by us | Ours |

The source code in this repository is released under the MIT License (see `LICENSE`).

## AI use

We used AI tools in making this game:
- **Code:** written with Claude (Anthropic), directed and play-tested by us.
- **Concept art and textures:** Midjourney and Nano Banana Pro, from our own prompts and art direction.
- **3D models:** Tripo, image-to-3D from that concept art, then cleaned up, re-rigged and animated in our own pipeline.
- **Music and voice:** Suno, from our own prompts and scripts. We cut the seamless loops, split and processed the voice lines, and mixed everything ourselves.

---

## 中文说明

**一座被对折的城市，另一半倒挂在你头顶。按 Shift，掉进那座城。** 1v1 浏览器射击游戏，为 GitHub Game Off 2026 制作，主题 SHIFT。

- **玩法：** 先把对手击倒 3 / 5 / 10 次（开局自选）的一方获胜，对手是人机。按 Shift 翻面，重力反转，你会朝头顶的另一座城落下；落下时你是一颗铁球，砸中对手直接击倒。城市每 26 秒变形一次，楼会升降，路线跟着变。
- **操作：** WASD 移动，空格跳，Shift 翻面，左键开火，右键瞄准，R 换弹，1 / 2 / Q 换枪，Z 静步，C 蹲，V 切换第一 / 第三人称。按键都能在设置里改。
- **本地运行：** 在这个文件夹里运行 `python3 -m http.server 8000`，浏览器打开 http://localhost:8000 。直接双击 `index.html` 打不开。
- **素材和 AI 使用**：见上面的英文部分。
