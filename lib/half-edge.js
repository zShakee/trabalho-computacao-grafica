export class Vertex {
  constructor(vid, x, y, z, color = [0.5, 0.2, 0.4, 1.0]) {
    this.vid = vid;

    this.position = [x, y, z, 1];
    this.normal = [0.0, 0.0, 0.0, 0.0];
    this.color = color;

    this.he = null;
  }
}

export class HalfEdge {
  constructor(vertex) {
    this.vertex = vertex; // vértice de origem da semi-aresta

    this.next = null;
    this.face = null;

    this.opposite = null;
  }
}

export class Face {
  constructor(baseHe) {
    this.baseHe = baseHe;
    this.normal = [0, 0, 0]; // normal NÃO normalizada
  }
}

export class HalfEdgeDS {
  constructor() {
    this.vertices = [];
    this.halfEdges = [];
    this.faces = [];
  }

  build(coords, trigs) {
    for (let vid = 0; vid < coords.length; vid += 4) {
      const x = coords[vid];
      const y = coords[vid + 1];
      const z = coords[vid + 2];

      const v = new Vertex(vid / 4, x, y, z);
      this.vertices.push(v);
    }

    for (let tid = 0; tid < trigs.length; tid += 3) {
      const v0 = this.vertices[trigs[tid + 0]];
      const v1 = this.vertices[trigs[tid + 1]];
      const v2 = this.vertices[trigs[tid + 2]];

      const he0 = new HalfEdge(v0);
      const he1 = new HalfEdge(v1);
      const he2 = new HalfEdge(v2);

      const face = new Face(he0);
      this.faces.push(face);

      he0.face = face;
      he1.face = face;
      he2.face = face;

      he0.next = he1;
      he1.next = he2;
      he2.next = he0;

      this.halfEdges.push(he0, he1, he2);
    }

    this.computeOpposites();
    this.computeVertexHe();

    this.computeFaceNormals();
    this.computeNormals();
  }

  computeOpposites() {
    const visited = new Map();

    for (let hid = 0; hid < this.halfEdges.length; hid++) {
      const a = this.halfEdges[hid].vertex.vid;
      const b = this.halfEdges[hid].next.vertex.vid;

      const k = Math.min(a, b) * this.vertices.length + Math.max(a, b);

      const op = visited.get(k);
      if (op !== undefined) {
        op.opposite = this.halfEdges[hid];
        this.halfEdges[hid].opposite = op;

        visited.delete(k);
      } else {
        visited.set(k, this.halfEdges[hid]);
      }
    }
  }

  computeVertexHe() {
    for (let hid = 0; hid < this.halfEdges.length; hid++) {
      const he = this.halfEdges[hid];
      const v = he.vertex;

      if (v.he === null) {
        v.he = he;
      } else if (he.opposite === null) {
        v.he = he;
      }
    }
  }

  estrela(v) {
    const faces = [];
    const start = v.he;
    if (start === null) {
      return faces; 
    }

    const maxSteps = this.halfEdges.length; 
    let he = start;
    let steps = 0;

    do {
      faces.push(he.face);

      const opposite = he.next.next.opposite;
      if (opposite === null) {
        break; // chegou no bordo
      }
      he = opposite;
      steps++;
    } while (he !== start && steps < maxSteps);

    return faces;
  }

  computeFaceNormals() {
    for (const face of this.faces) {
      const v0 = face.baseHe.vertex.position;
      const v1 = face.baseHe.next.vertex.position;
      const v2 = face.baseHe.next.next.vertex.position;

      const a = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
      const b = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];

      face.normal = [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ];
    }
  }

  computeNormals() {
    for (const v of this.vertices) {
      const n = [0, 0, 0];

      for (const face of this.estrela(v)) {
        n[0] += face.normal[0];
        n[1] += face.normal[1];
        n[2] += face.normal[2];
      }

      const length = Math.hypot(n[0], n[1], n[2]);
      v.normal = length > 0
        ? [n[0] / length, n[1] / length, n[2] / length, 0]
        : [0, 1, 0, 0];
    }
  }

  getVBOs() {
    const coords = [];
    const colors = [];
    const normals = [];
    const indices = [];

    for (let vId = 0; vId < this.vertices.length; vId++) {
      const v = this.vertices[vId];

      coords.push(...v.position);
      colors.push(...v.color);
      normals.push(...v.normal);
    }

    for (let hid = 0; hid < this.halfEdges.length; hid++) {
      indices.push(this.halfEdges[hid].vertex.vid);
    }

    return [coords, colors, normals, indices];
  }
}
