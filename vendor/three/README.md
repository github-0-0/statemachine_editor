Three.js 0.188.0 (MIT, see LICENSE), copied from the npm package so the editor works offline.
The only change is import paths: `OrbitControls.js`, `GLTFLoader.js`, `BufferGeometryUtils.js` and `SkeletonUtils.js`
import `./three.module.js` instead of `three`, and each other from this folder.
The `.d.ts` files are our own. They take the types from the npm package `@types/three`, so keep both at the same version.
