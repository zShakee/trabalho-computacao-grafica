/**
 * Carrega uma imagem e cria uma textura sRGB com cadeia completa de mipmaps.
 * O nível 0 é a imagem original; cada nível seguinte é gerado reduzindo a imagem
 * em um canvas 2D, o que evita cintilação (aliasing) no chão distante.
 * O formato 'rgba8unorm-srgb' faz a GPU converter para espaço linear na amostragem.
 */
export async function createMippedTexture(gpu, url) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Não foi possível carregar ${url}: HTTP ${response.status}.`);
    }
    const bitmap = await createImageBitmap(await response.blob());

    const width = bitmap.width;
    const height = bitmap.height;
    const mipLevelCount = Math.floor(Math.log2(Math.max(width, height))) + 1;

    const texture = gpu.device.createTexture({
        size: [width, height, 1],
        format: 'rgba8unorm-srgb',
        mipLevelCount,
        usage: GPUTextureUsage.TEXTURE_BINDING
            | GPUTextureUsage.COPY_DST
            | GPUTextureUsage.RENDER_ATTACHMENT,
    });

    gpu.device.queue.copyExternalImageToTexture(
        { source: bitmap },
        { texture, mipLevel: 0 },
        [width, height],
    );

    for (let level = 1; level < mipLevelCount; level++) {
        const w = Math.max(1, width >> level);
        const h = Math.max(1, height >> level);

        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, w, h);

        gpu.device.queue.copyExternalImageToTexture(
            { source: canvas },
            { texture, mipLevel: level },
            [w, h],
        );
    }

    return texture;
}