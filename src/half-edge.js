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
    this.vertex = vertex;

    this.next = null;
    this.face = null;

    this.opposite = null;
  }
}

export class Face {
  constructor(baseHe) {
    this.baseHe = baseHe;
  }
}

export class HalfEdgeDS {
  constructor() {
    this.vertices = [];
    this.halfEdges = [];
    this.faces = [];
  }

  build(coords, trigs) {
    // Build vertices.
    for (let vid = 0; vid < coords.length; vid+=4) {
      const x = coords[vid];
      const y = coords[vid + 1];
      const z = coords[vid + 2];

      const v = new Vertex(vid / 4, x, y, z);
      this.vertices.push(v);
    }

    // Build faces and half-edges.
    for (let tid = 0; tid < trigs.length; tid+=3) {
      const v0  = this.vertices[ trigs[tid + 0] ];
      const v1  = this.vertices[ trigs[tid + 1] ];
      const v2  = this.vertices[ trigs[tid + 2] ];

      const he0 = new HalfEdge(v0);
      const he1 = new HalfEdge(v1);
      const he2 = new HalfEdge(v2);

      const face = new Face(he0);
      this.faces.push(face);

      // Assign faces.
      he0.face = face;
      he1.face = face;
      he2.face = face;

      // Link the face cycle.
      he0.next = he1;
      he1.next = he2;
      he2.next = he0;

      this.halfEdges.push(he0, he1, he2);
    }

    this.computeOpposites();
    this.computeVertexHe();

    this.computeNormals();

  }

  computeOpposites() {
    const visited = {};

    for (let hid = 0; hid < this.halfEdges.length; hid ++) {
      const a = this.halfEdges[hid].vertex.vid;
      const b = this.halfEdges[hid].next.vertex.vid;

      const k = `k${Math.min(a,b)},${Math.max(a,b)}`;

      if (visited[k] !== undefined) {
        const op = visited[k];
        op.opposite = this.halfEdges[hid];
        this.halfEdges[hid].opposite = op;

        delete visited[k];
      }
      else {
        visited[k] = this.halfEdges[hid];
      }
    }
  }

  computeVertexHe() {
    for (let hid = 0; hid < this.halfEdges.length; hid ++) {
      const v = this.halfEdges[hid].vertex;

      if (v.he === null) {
        v.he = this.halfEdges[hid];
      }
      else if(this.halfEdges[hid].opposite === null) {
        v.he = this.halfEdges[hid];
      }
    }
  }

  // Normal de cada vértice = soma das normais (não normalizadas, logo ponderadas
  // pela área) das faces da estrela do vértice, normalizada ao final.
  // As faces incidentes são obtidas percorrendo a half-edge com estrela(v).
  computeNormals() {
    for (let vId = 0; vId < this.vertices.length; vId ++) {
      const v = this.vertices[vId];
      const sum = [0.0, 0.0, 0.0];

      const star = this.estrela(v);
      for (let i = 0; i < star.length; i ++) {
        const he0 = star[i].face.baseHe;
        const he1 = he0.next;
        const he2 = he1.next;

        const v0 = he0.vertex.position;
        const v1 = he1.vertex.position;
        const v2 = he2.vertex.position;

        const vec1 = [v1[0]-v0[0], v1[1]-v0[1], v1[2]-v0[2]]; // v1-v0
        const vec2 = [v2[0]-v0[0], v2[1]-v0[1], v2[2]-v0[2]]; // v2-v0

        sum[0] += vec1[1] * vec2[2] - vec1[2] * vec2[1];
        sum[1] += vec1[2] * vec2[0] - vec1[0] * vec2[2];
        sum[2] += vec1[0] * vec2[1] - vec1[1] * vec2[0];
      }

      const len = Math.hypot(sum[0], sum[1], sum[2]);
      if (len === 0) {
        v.normal = [0.0, 1.0, 0.0, 0.0]; // vértice isolado ou degenerado
      }
      else {
        v.normal = [sum[0] / len, sum[1] / len, sum[2] / len, 0.0];
      }
    }
  }

  getVBOs() {
    const coords  = [];
    const colors  = [];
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

  // Estrela de v: devolve uma semi-aresta que SAI de v para cada face incidente.
  //
  // Dada h saindo de v (h.vertex === v):
  //   h.next.next é a semi-aresta que CHEGA em v na mesma face, e
  //   h.next.next.opposite sai de v na face vizinha  -> um sentido de giro;
  //   h.opposite.next também sai de v, na face vizinha do outro lado -> sentido contrário.
  //
  // Vértice interno: o primeiro giro volta a v.he e o ciclo fecha.
  // Vértice de bordo: o giro para quando opposite === null; então volta-se a v.he
  // e gira-se no sentido contrário até o outro bordo, para não perder nenhuma face
  // nas aberturas da base do modelo.
  estrela(v) {
    const start = v.he;
    if (start === null) {
      return [];
    }

    const star = [start];
    const limit = this.halfEdges.length; // proteção contra malhas não-variedade
    let closed = false;

    // Sentido 1: h -> h.next.next.opposite
    let h = start;
    while (star.length <= limit) {
      const nxt = h.next.next.opposite;
      if (nxt === null) {
        break; // bordo
      }
      if (nxt === start) {
        closed = true; // voltou ao início: vértice interno
        break;
      }
      star.push(nxt);
      h = nxt;
    }

    // Sentido 2 (só se encontrou bordo): h -> h.opposite.next
    if (!closed) {
      h = start;
      while (star.length <= limit) {
        const op = h.opposite;
        if (op === null) {
          break; // outro bordo
        }
        const nxt = op.next;
        if (nxt === start) {
          break;
        }
        star.push(nxt);
        h = nxt;
      }
    }

    return star;
  }
}