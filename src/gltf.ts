import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

const DRACO_PATH = 'https://www.gstatic.com/draco/versioned/decoders/1.5.7/'
const KTX2_PATH = 'https://cdn.jsdelivr.net/npm/three@0.182.0/examples/jsm/libs/basis/'

export function createGLTFLoader(renderer: THREE.WebGLRenderer) {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  // GLTFLoader awaits this promise for EXT_meshopt_compression; explicitly warm it
  // before parsing large compressed assets to avoid decoder startup races.
  void MeshoptDecoder.ready
  const draco = new DRACOLoader()
  draco.setDecoderPath(DRACO_PATH)
  draco.setWorkerLimit(Math.max(1, Math.min(4, navigator.hardwareConcurrency || 2)))
  loader.setDRACOLoader(draco)
  const ktx2 = new KTX2Loader()
  ktx2.setTranscoderPath(KTX2_PATH)
  ktx2.detectSupport(renderer)
  loader.setKTX2Loader(ktx2)
  return { loader, dispose: () => { draco.dispose(); ktx2.dispose() } }
}
