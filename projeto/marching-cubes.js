
const CORNERS = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [1, 1, 1],
  [0, 1, 1],
];
const EDGES = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 0],
  [4, 5],
  [5, 6],
  [6, 7],
  [7, 4],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

const FACES = [
  { cycle: [0, 1, 2, 3], normal: [0, 0, -1] },
  { cycle: [4, 5, 6, 7], normal: [0, 0, 1] },
  { cycle: [0, 1, 5, 4], normal: [0, -1, 0] },
  { cycle: [3, 2, 6, 7], normal: [0, 1, 0] },
  { cycle: [0, 3, 7, 4], normal: [-1, 0, 0] },
  { cycle: [1, 2, 6, 5], normal: [1, 0, 0] },
];

function buildTriangleTable() {
  const edgeBetween = new Map();
  EDGES.forEach(([a, b], e) => {
    edgeBetween.set(a * 8 + b, e);
    edgeBetween.set(b * 8 + a, e);
  });

  const cycles = FACES.map(({ cycle, normal }) => {
    const [p0, p1, p2] = [cycle[0], cycle[1], cycle[2]].map((c) => CORNERS[c]);
    const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const w = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
    const cross = [
      u[1] * w[2] - u[2] * w[1],
      u[2] * w[0] - u[0] * w[2],
      u[0] * w[1] - u[1] * w[0],
    ];
    const facing =
      cross[0] * normal[0] + cross[1] * normal[1] + cross[2] * normal[2];
    return facing > 0 ? cycle : [...cycle].reverse();
  });

  const table = [];
  for (let mask = 0; mask < 256; mask++) {
    const inside = (corner) => ((mask >> corner) & 1) === 1;

    const next = new Map();
    for (const cycle of cycles) {
      const faceEdges = cycle.map((c, k) =>
        edgeBetween.get(c * 8 + cycle[(k + 1) % 4]),
      );
      const crossed = [];
      for (let k = 0; k < 4; k++) {
        if (inside(cycle[k]) !== inside(cycle[(k + 1) % 4])) {
          crossed.push(k);
        }
      }
      if (crossed.length === 2) {
        const entry = crossed.find((k) => !inside(cycle[k]));
        const exit = crossed.find((k) => inside(cycle[k]));
        next.set(faceEdges[entry], faceEdges[exit]);
      } else if (crossed.length === 4) {
        for (let k = 0; k < 4; k++) {
          if (inside(cycle[k])) {
            next.set(faceEdges[(k + 3) % 4], faceEdges[k]);
          }
        }
      }
    }

    const triangles = [];
    const visited = new Set();
    for (const start of next.keys()) {
      if (visited.has(start)) {
        continue;
      }
      const loop = [];
      let edge = start;
      do {
        if (edge === undefined) {
          throw new Error(`Marching cubes table: open loop in case ${mask}.`);
        }
        loop.push(edge);
        visited.add(edge);
        edge = next.get(edge);
      } while (edge !== start);
      for (let m = 1; m < loop.length - 1; m++) {
        triangles.push(loop[0], loop[m], loop[m + 1]);
      }
    }
    table.push(Uint8Array.from(triangles));
  }
  return table;
}

const TRIANGLE_TABLE = buildTriangleTable();
const SNAP = 1e-9;

const EDGE_INFO = EDGES.map(([a, b]) => {
  const ca = CORNERS[a];
  const cb = CORNERS[b];
  const axis = ca[0] !== cb[0] ? 0 : ca[1] !== cb[1] ? 1 : 2;
  return { axis, lower: ca[axis] < cb[axis] ? ca : cb };
});

export function marchingCubes(
  field,
  bounds = {},
  resolution = 64,
  gradient = null,
) {
  const {
    minX = -1,
    maxX = 1,
    minY = -1,
    maxY = 1,
    minZ = -1,
    maxZ = 1,
  } = bounds;
  const [nx, ny, nz] = Array.isArray(resolution)
    ? resolution
    : [resolution, resolution, resolution];
  if (typeof field !== "function") {
    throw new TypeError("The implicit field must be a function.");
  }
  if (
    ![minX, maxX, minY, maxY, minZ, maxZ].every(Number.isFinite) ||
    minX >= maxX ||
    minY >= maxY ||
    minZ >= maxZ
  ) {
    throw new RangeError("Bounds must be finite and strictly increasing.");
  }
  if (
    ![nx, ny, nz].every((value) => Number.isSafeInteger(value) && value > 0)
  ) {
    throw new RangeError("Grid resolution must contain positive integers.");
  }

  const dx = (maxX - minX) / nx;
  const dy = (maxY - minY) / ny;
  const dz = (maxZ - minZ) / nz;
  const strideY = nx + 1;
  const strideZ = (nx + 1) * (ny + 1);
  const sampleIndex = (i, j, k) => k * strideZ + j * strideY + i;

  const samples = new Float64Array(strideZ * (nz + 1));
  for (let k = 0; k <= nz; k++) {
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const value = field(minX + i * dx, minY + j * dy, minZ + k * dz);
        if (!Number.isFinite(value)) {
          throw new RangeError(
            "The implicit field must return finite numbers at every grid vertex.",
          );
        }
        samples[sampleIndex(i, j, k)] = value;
      }
    }
  }

  const h = 0.01 * Math.min(dx, dy, dz);
  const gradientAt =
    gradient ??
    ((x, y, z) => [
      (field(x + h, y, z) - field(x - h, y, z)) / (2 * h),
      (field(x, y + h, z) - field(x, y - h, z)) / (2 * h),
      (field(x, y, z + h) - field(x, y, z - h)) / (2 * h),
    ]);

  const positions = [];
  const normals = [];
  const indices = [];
  const edgeVertex = new Int32Array(3 * samples.length).fill(-1);
  const gridVertex = new Int32Array(samples.length).fill(-1);
  const values = new Float64Array(8);

  const addVertex = (x, y, z) => {
    let [gx, gy, gz] = gradientAt(x, y, z);
    const length = Math.hypot(gx, gy, gz);
    if (length > 0) {
      gx /= length;
      gy /= length;
      gz /= length;
    }
    positions.push(x, y, z, 1);
    normals.push(gx, gy, gz, 0);
    return positions.length / 4 - 1;
  };

  const vertexOnEdge = (i, j, k, e) => {
    const [a, b] = EDGES[e];
    const fa = values[a];
    const fb = values[b];
    const s = fa / (fa - fb);

    if (s <= SNAP || s >= 1 - SNAP) {
      const corner = CORNERS[s <= SNAP ? a : b];
      const index = sampleIndex(i + corner[0], j + corner[1], k + corner[2]);
      if (gridVertex[index] < 0) {
        gridVertex[index] = addVertex(
          minX + (i + corner[0]) * dx,
          minY + (j + corner[1]) * dy,
          minZ + (k + corner[2]) * dz,
        );
      }
      return gridVertex[index];
    }

    const { axis, lower } = EDGE_INFO[e];
    const key =
      3 * sampleIndex(i + lower[0], j + lower[1], k + lower[2]) + axis;
    if (edgeVertex[key] < 0) {
      edgeVertex[key] = addVertex(
        minX + (i + CORNERS[a][0] + s * (CORNERS[b][0] - CORNERS[a][0])) * dx,
        minY + (j + CORNERS[a][1] + s * (CORNERS[b][1] - CORNERS[a][1])) * dy,
        minZ + (k + CORNERS[a][2] + s * (CORNERS[b][2] - CORNERS[a][2])) * dz,
      );
    }
    return edgeVertex[key];
  };

  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [ox, oy, oz] = CORNERS[c];
          values[c] = samples[sampleIndex(i + ox, j + oy, k + oz)];
          if (values[c] < 0) {
            mask |= 1 << c;
          }
        }
        if (mask === 0 || mask === 255) {
          continue;
        }

        const triangles = TRIANGLE_TABLE[mask];
        for (let t = 0; t < triangles.length; t += 3) {
          const v0 = vertexOnEdge(i, j, k, triangles[t]);
          const v1 = vertexOnEdge(i, j, k, triangles[t + 1]);
          const v2 = vertexOnEdge(i, j, k, triangles[t + 2]);
          if (v0 !== v1 && v1 !== v2 && v0 !== v2) {
            indices.push(v0, v1, v2);
          }
        }
      }
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

export function tableField(x, y, z) {
  return Math.max(
    x * x + z * z - 0.36 - 2.5 * (y - 0.8) * (y - 0.8),
    -y,
    y - 1.6,
  );
}

export function tableGradient(x, y, z) {
  const side = x * x + z * z - 0.36 - 2.5 * (y - 0.8) * (y - 0.8);
  const bottom = -y;
  const top = y - 1.6;

  if (side >= bottom && side >= top) {
    return [2 * x, -5 * (y - 0.8), 2 * z];
  }
  return bottom >= top ? [0, -1, 0] : [0, 1, 0];
}

export const TABLE_BOUNDS = {
  minX: -1.6,
  maxX: 1.6,
  minY: -0.2,
  maxY: 1.8,
  minZ: -1.6,
  maxZ: 1.6,
};
export const TABLE_RESOLUTION = [128, 100, 128];

export function createTableMesh() {
  return marchingCubes(
    tableField,
    TABLE_BOUNDS,
    TABLE_RESOLUTION,
    tableGradient,
  );
}
