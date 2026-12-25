import type { Object3D } from 'three'

// Per-node visibility lives in userData, which GLTFExporter writes to glTF `extras`.
// That carries it through project save/open and tour export without a format change.
const KEY = 'archtourHidden'

export function setNodeHidden(node: Object3D, hidden: boolean) {
  node.visible = !hidden
  if (hidden) node.userData[KEY] = true
  else delete node.userData[KEY]
}

export function applyHiddenNodes(root: Object3D) {
  root.traverse(node => { if (node.userData[KEY]) node.visible = false })
}

/** three.js sanitizes node names for animation paths; show the authored name. */
export function nodeName(node: Object3D): string {
  return (typeof node.userData.name === 'string' && node.userData.name) || node.name || node.type
}
