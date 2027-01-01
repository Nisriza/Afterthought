# Afterthought

*A little place to leave what feels heavy.*

Afterthought is a quiet, first-person 3D walk through nature that runs in the browser and installs like an app. Walk without an edge, sit, lie down, swim, write something if you want to, and watch it leave.

![Flower Garden](public/assets/real/cards/flower-garden.webp)

## Places

| Day | Night |
|---|---|
| Morning Beach, Sunset Beach, Forest Trail, Flower Garden | Starry Night Hill, Rainy Night |

Each place lets a written note go in its own way: in a bottle on the sea, on the river, with the wind, or as petals.

## Privacy

There is no account, no analytics and no server. What you write stays in memory on your device and is erased when it is let go or discarded.

## Comfort

Reduced motion, reduced visual effects, brightness, text size, sound captions, volume and mute are built in. Rain blinking is off by default.

Afterthought is for rest and expression. It is not therapy and does not replace professional care.

## Run it

Needs Node.js 22 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:3000. `npm run build` writes the finished site to `dist/`, ready for any static host. On a live site, visitors are asked to install the app first; the opening ride and the places are inside it. On phones the view turns sideways by itself.

## Hosting from this repository

On Cloudflare Pages or Netlify, use the build command `npm run build` and the output folder `dist`.

## Built with

React, TypeScript, Vite, Tailwind CSS and Three.js. All sound is generated live in the browser.

## Credits

- Models, textures and skies: [Poly Haven](https://polyhaven.com), CC0
- Fonts: Cormorant Garamond and DM Sans, SIL Open Font License (see `public/assets/fonts`)
