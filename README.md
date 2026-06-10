# ⛳ GolfRoyale 3D

Minigolf **multijugador online en 3D** (Three.js + Node.js + Socket.IO). **4 mapas y 39 hoyos** con física vertical real: gravedad, rampas con altura, plataformas elevadas, pozos por los que caes, trampolines que lanzan la bola por los aires (¡puedes volar por encima de muros y agua!), arena, hielo, bumpers y colisión entre bolas. Salas con anfitrión, rondas sincronizadas con tiempo límite y marcador en vivo.

Es el hermano 3D de [golfroyale](https://github.com/jxrdix23/golfroyale) (la versión 2D): mismo servidor de salas y mismos mapas base, cliente nuevo en 3D.

![Node](https://img.shields.io/badge/node-%3E%3D18-green) ![License](https://img.shields.io/badge/license-MIT-blue)

## 🎮 Cómo se juega

- Crea una sala y comparte el enlace. El anfitrión 👑 elige **mapa** (Clásico ⛳ 12 · Tropical 🏝️ 9 · Caos 🌀 9 · **Salto 🎢 9 con alturas**), **tiempo por hoyo** y **colisión entre bolas**.
- **Arrastra desde la bola hacia atrás** (tirachinas) y suelta para golpear.
- **Botón derecho**: girar la cámara · **Rueda**: zoom. La cámara sigue tu bola (también en el aire).
- Todos juegan el mismo hoyo a la vez: se pasa cuando **todos embocan o se acaba el tiempo** (quien no terminó recibe par+2).
- Mapa Salto 🎢: rampas de verdad, mesetas con el hoyo en alto, **pozos** (🕳️ +1 golpe si caes), **trampolines naranjas** que te hacen volar sobre agua y muros, y torres a las que solo se llega saltando.

## 🚀 Ejecutar en local

```bash
npm install
npm start
# abre http://localhost:3001
```

## ☁️ Desplegar gratis (Render)

Usa WebSockets persistentes → necesita un servidor Node siempre activo (Vercel serverless no vale).
Sube el repo a GitHub, en [render.com](https://render.com) → **New → Web Service** → conecta el repo y `render.yaml` hace el resto.

## 🛠️ Estructura

```
server.js              Servidor Express + Socket.IO (salas, rondas, marcador, chat)
public/index.html      Lobby, sala de espera, HUD, chat y pantalla final
public/courses.js      Los 4 mapas (39 hoyos) como rejillas ASCII de tiles
public/game3d.js       Cliente Three.js: escena 3D, física con gravedad, entrada y red
tools/validate-courses.js  Validador de mapas
tools/test-bot.js      Bot de pruebas multijugador
```

### Crear tus propios hoyos

Cada hoyo es una rejilla de 24×15 caracteres en `public/courses.js`:

| Tile | Significado |
|------|-------------|
| `#` | Muro (se puede sobrevolar… y aterrizar encima) |
| `.` `S` `H` | Césped, salida y hoyo |
| `s` `w` `i` `B` | Arena, agua, hielo, bumper |
| `>` `<` `^` `v` | Pendientes (empujan la bola) |
| `1` `2` | Plataformas elevadas (1 o 2 niveles) |
| `R` `L` `T` `D` | Rampas reales que **suben** hacia esa dirección |
| `O` | Pozo: te caes (+1 golpe) |
| `J` | Trampolín: lanza la bola al aire |

`S` y `H` colocados junto a plataformas heredan su altura (salidas y hoyos en alto).
Valida con: `node tools/validate-courses.js`

## 📄 Licencia

MIT
