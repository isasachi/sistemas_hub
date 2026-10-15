import dns from 'node:dns'
import { describe, expect, it, vi } from 'vitest'
import { clasificarDestino, desenvolver, esFotoProducto, ipPrivada, leerHtml, leerShopify, textoPlano, traer, urlPermitida, urlShopify } from './tienda'

describe('destino del anuncio', () => {
  it('descarta lo que no es una tienda', () => {
    expect(clasificarDestino(null)).toBe('sin_url')
    expect(clasificarDestino('https://api.whatsapp.com/send')).toBe('whatsapp')
    expect(clasificarDestino('http://instagram.com/x')).toBe('red_social')
    expect(clasificarDestino('http://fb.me/')).toBe('red_social')
    expect(clasificarDestino('http://itunes.apple.com/app/id1')).toBe('app')
    expect(clasificarDestino('ftp://x.com/a')).toBe('no_web')
    expect(clasificarDestino('https://tarastore.cl/products/mopa')).toBeNull()
  })

  it('saca la página real de un envoltorio de GemPages', () => {
    const u = 'https://x.myshopify.com/a/gempages?view_live_url=https%3A%2F%2Fy.myshopify.com%2Fproducts%2Fjarabe'
    expect(desenvolver(u)).toBe('https://y.myshopify.com/products/jarabe')
    expect(desenvolver('https://a.com/products/b?utm_source=fb')).toBe('https://a.com/products/b?utm_source=fb')
  })

  it('arma el endpoint de Shopify sin la query', () => {
    expect(urlShopify('https://a.com/products/mopa?_pos=1')).toBe('https://a.com/products/mopa.js')
    expect(urlShopify('https://a.com/collections/x/products/mopa/')).toBe('https://a.com/collections/x/products/mopa.js')
    expect(urlShopify('https://a.com/productos/mopa/')).toBeNull()
  })
})

describe('red', () => {
  it('no le pega a IPs privadas ni a la metadata del server', () => {
    for (const u of ['http://169.254.169.254/latest', 'http://127.0.0.1/', 'http://10.0.0.1/', 'http://192.168.1.1/', 'http://100.64.0.1/', 'http://[::1]/', 'http://localhost/', 'https://a.com:8443/', 'ftp://a.com/']) {
      expect(urlPermitida(new URL(u)), u).toBe(false)
    }
    expect(urlPermitida(new URL('http://8.8.8.8/'))).toBe(true)
    expect(ipPrivada('172.20.1.1')).toBe(true)
    expect(ipPrivada('172.32.1.1')).toBe(false)
  })

  it('un nombre que RESUELVE a una IP privada se corta al conectar', async () => {
    const spy = vi.spyOn(dns, 'lookup').mockImplementation(((_h: string, _o: unknown, cb: (e: null, d: dns.LookupAddress[]) => void) =>
      cb(null, [{ address: '169.254.169.254', family: 4 }])) as unknown as typeof dns.lookup)
    expect(await traer('http://tienda-trampa.example/')).toBeNull()
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('lectura', () => {
  it('Shopify: título, descripción en texto y fotos absolutas sin repetir tamaños', () => {
    const l = leerShopify(
      {
        title: 'Mopa giratoria 360&#39;',
        description: '<p>Limpia <b>sin agacharte</b>.</p><ul><li>Seca en segundos</li></ul>',
        featured_image: '//cdn.shopify.com/s/files/mopa.jpg?v=1',
        images: ['//cdn.shopify.com/s/files/mopa.jpg?v=1', '//cdn.shopify.com/s/files/mopa_600x.jpg', '//cdn.shopify.com/s/files/uso.png', '//cdn.shopify.com/s/files/logo.png'],
      },
      'https://a.com/products/mopa.js',
    )!
    expect(l.fuente).toBe('shopify')
    expect(l.nombre).toBe("Mopa giratoria 360'")
    expect(l.texto).toBe('Limpia sin agacharte .\nSeca en segundos')
    expect(l.imagenes).toEqual(['https://cdn.shopify.com/s/files/mopa.jpg?v=1', 'https://cdn.shopify.com/s/files/uso.png'])
  })

  it('JSON-LD de producto (también dentro de @graph) antes que Open Graph', () => {
    const html = `<html><head><title>Inicio | Tienda</title>
      <meta property="og:title" content="Tienda X">
      <meta property="og:image" content="/img/og.jpg">
      <script type="application/ld+json">{"@graph":[{"@type":"Organization"},{"@type":"Product","name":"Faja reductora","description":"Moldea la cintura","image":["https://cdn.x.com/faja.webp",{"url":"https://cdn.x.com/faja2.jpg"}]}]}</script>
      </head><body><nav>Menú</nav><p>Úsala todo el día</p><script>var a=1</script></body></html>`
    const l = leerHtml(html, 'https://x.com/p/faja')!
    expect(l.fuente).toBe('jsonld')
    expect(l.nombre).toBe('Faja reductora')
    expect(l.imagenes).toEqual(['https://cdn.x.com/faja.webp', 'https://cdn.x.com/faja2.jpg', 'https://x.com/img/og.jpg'])
    expect(l.texto).toContain('Moldea la cintura')
    expect(l.texto).toContain('Úsala todo el día')
    expect(l.texto).not.toContain('var a')
  })

  it('sin JSON-LD cae a Open Graph, y sin título no hay producto', () => {
    const cuerpo = `<body><p>${'Reduce el vello y deja la piel suave. '.repeat(4)}</p></body>`
    expect(leerHtml(`<meta content="Sérum Velour" property="og:title"><meta property="og:image" content="https://c.com/v.jpg">${cuerpo}`, 'https://c.com')).toMatchObject({
      fuente: 'og',
      nombre: 'Sérum Velour',
      imagenes: ['https://c.com/v.jpg'],
    })
    expect(leerHtml('<body>hola</body>', 'https://c.com')).toBeNull()
  })

  it('un cascarón (sin JSON-LD ni texto) no es un producto: el aviso de baja de Lovable', () => {
    const aviso =
      '<title>Website Takedown Notice - Lovable Trust &amp; Safety</title><meta property="og:image" content="https://lovable.dev/opengraph-image.png"><body><div id="root"></div></body>'
    expect(leerHtml(aviso, 'https://bazar.lovable.app/blocked')).toBeNull()
  })

  it('las fotos de producto no son logos, íconos ni vectores', () => {
    expect(esFotoProducto('https://c.com/files/logo-tienda.png')).toBe(false)
    expect(esFotoProducto('https://c.com/files/a.svg')).toBe(false)
    expect(esFotoProducto('https://c.com/files/mopa.jpg?v=2')).toBe(true)
  })

  it('texto plano decodifica entidades y quita el marcado', () => {
    expect(textoPlano('<p>Env&iacute;o &amp; garant&#237;a</p><style>p{}</style>')).toBe('Envío & garantía')
  })
})
