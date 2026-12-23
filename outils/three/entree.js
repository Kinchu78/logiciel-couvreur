// Pièces de three.js utilisées par la vue 3D. Pour refaire app/vendor/three/three.min.js :
// npm i three esbuild && npx esbuild entree.js --bundle --minify --format=esm --legal-comments=none --outfile=three.min.js
export { BufferGeometry, Color, CanvasTexture, CylinderGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, CircleGeometry, Fog, SphereGeometry, BackSide, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
