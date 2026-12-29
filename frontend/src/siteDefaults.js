// Generado desde backend/lib/site.js (DEFAULT_HOME): contenido inicial del
// inicio público, usado mientras carga /api/site/home o si la API falla.
// Para cambiar el contenido inicial, editar el backend y volver a generar:
//   cd backend && node scripts/exportSiteDefaults.js
export const DEFAULT_HOME = {
  "version": 1,
  "whatsapp": {
    "number": "59169618264",
    "message": "Hola PCX, quiero cotizar un tablero organizador."
  },
  "nav": [
    {
      "label": "Inicio",
      "target": "top"
    },
    {
      "label": "Productos",
      "target": "cotizar"
    },
    {
      "label": "Combos",
      "target": "combos"
    },
    {
      "label": "Talleres reales",
      "target": "galeria"
    },
    {
      "label": "Testimonios",
      "target": "testimonios"
    },
    {
      "label": "Ubicaciones",
      "target": "tiendas"
    },
    {
      "label": "Contacto",
      "to": "/contacto"
    }
  ],
  "sections": [
    {
      "type": "hero",
      "enabled": true,
      "eyebrow": "Tableros organizadores PCX",
      "title": "Orden, eficiencia y espacio para",
      "highlight": "lo que importa.",
      "body": "Organiza tus herramientas, optimiza tu espacio y trabaja con más comodidad. PCX Acero y PCX Armonía, la solución perfecta para tu hogar, taller u oficina.",
      "bullets": [
        {
          "icon": "▦",
          "text": "Más orden"
        },
        {
          "icon": "◔",
          "text": "Mayor productividad"
        },
        {
          "icon": "⤢",
          "text": "Espacios aprovechados"
        }
      ],
      "lines": [
        {
          "name": "ACERO",
          "tagline": "Para talleres, garajes e industria.",
          "image": "/catalogos/acero-cover.jpg"
        },
        {
          "name": "ARMONÍA",
          "tagline": "Para el hogar, oficinas y espacios creativos.",
          "image": "/catalogos/armonia-cover.jpg"
        }
      ]
    },
    {
      "type": "facts",
      "enabled": true,
      "prices": {
        "title": "Precios",
        "subtitle": "Desde Bs 400 hasta Bs 2.000",
        "cards": [
          {
            "name": "PCX Armonía",
            "range": "Bs 400 – 1.500",
            "image": "/catalogos/armonia-cover.jpg"
          },
          {
            "name": "PCX Acero",
            "range": "Bs 600 – 2.000",
            "image": "/catalogos/acero-cover.jpg"
          }
        ],
        "note": "*Los precios pueden variar según el combo y los accesorios seleccionados."
      },
      "materials": {
        "title": "Materiales",
        "items": [
          "Tablero de acero al carbono de 1 mm de espesor.",
          "Accesorios metálicos de alta resistencia.",
          "Acabado con pintura electrostática de larga duración.",
          "Marca PCX en la parte superior."
        ],
        "images": [
          "/menu-images/RR15N.jpg",
          "/menu-images/A15N.jpg"
        ]
      },
      "stores": {
        "title": "Tiendas físicas",
        "subtitle": "Visítanos en nuestras tiendas:",
        "items": [
          {
            "city": "Cochabamba",
            "kind": "Fábrica + Showroom",
            "address": "Av. Elías Meneses y Llaunquenquiri, Zona El Paso",
            "maps": "https://www.google.com/maps/search/?api=1&query=-17.36172910302026,-66.25685966278849",
            "image": ""
          },
          {
            "city": "Santa Cruz",
            "kind": "Tienda",
            "address": "Calle Río Apere, Local N° 8, al lado de Western Union",
            "maps": "https://www.google.com/maps/search/?api=1&query=-17.75471968219731,-63.16571521955436",
            "image": ""
          }
        ],
        "note_title": "Envíos a nivel nacional",
        "note": "No tenemos tienda en La Paz, estamos en Cochabamba y Santa Cruz."
      }
    },
    {
      "type": "combos",
      "enabled": true,
      "title": "Combos o compra personalizable",
      "subtitle": "Tú eliges cómo armar tu espacio.",
      "items": [
        {
          "name": "Combo PCX Acero",
          "price": "Bs 569",
          "desc": "Tablero 61×95 cm + accesorios",
          "image": "/menu-images/T6195N.jpg"
        },
        {
          "name": "Combo PCX Armonía",
          "price": "Bs 400",
          "desc": "Tablero 64×64 cm + accesorios",
          "image": "/catalogos/armonia-cover.jpg"
        }
      ],
      "custom": {
        "title": "Compra personalizable",
        "body": "Elige el tablero, el color y los accesorios que necesitas. Crea tu propio combo.",
        "cta_label": "Armar mi pedido",
        "cta_to": "cotizar"
      },
      "image": "/menu-images/T9495R.jpg"
    },
    {
      "type": "quote",
      "enabled": true,
      "title": "Arma tu pedido",
      "subtitle": "Elige tus productos y envíanos el pedido por WhatsApp. Te confirmamos precio final, envío y forma de pago.",
      "show_combos": true,
      "cta_label": "Enviar pedido",
      "message_intro": "Hola PCX, quiero hacer este pedido:",
      "note": "Precios referenciales sin factura. El envío se cotiza según la ciudad."
    },
    {
      "type": "video",
      "enabled": false,
      "title": "Conoce todo sobre PCX",
      "badge": "Video educativo",
      "intro": "En este video te explicamos de forma sencilla:",
      "bullets": [
        "Para qué sirve",
        "Qué incluye",
        "Cómo se instala",
        "Tips de uso y organización"
      ],
      "url": "",
      "caption": "Tu taller, más organizado y eficiente"
    },
    {
      "type": "gallery",
      "enabled": false,
      "title": "Talleres reales, resultados reales",
      "subtitle": "Así transformamos espacios junto a nuestros clientes.",
      "items": []
    },
    {
      "type": "testimonials",
      "enabled": true,
      "title": "Lo que dicen nuestros clientes",
      "items": [
        {
          "name": "Carlos Méndez",
          "role": "Taller automotriz",
          "city": "Cochabamba",
          "quote": "El tablero me ayudó a tener todo más a la mano, no pierdo tiempo buscando herramientas. La calidad es excelente.",
          "stars": 5,
          "photo": ""
        },
        {
          "name": "Daniela Rojas",
          "role": "Hogar",
          "city": "Santa Cruz",
          "quote": "En casa me cambió la vida, ahora tengo todo organizado y se ve increíble. Los accesorios son muy prácticos.",
          "stars": 5,
          "photo": ""
        },
        {
          "name": "Jorge Villarroel",
          "role": "Mecánico",
          "city": "Cochabamba",
          "quote": "Muy buena calidad y resistencia. Lo uso a diario en el taller y sigue como nuevo. Totalmente recomendado.",
          "stars": 5,
          "photo": ""
        }
      ]
    },
    {
      "type": "closing",
      "enabled": true,
      "tagline": "Organiza tu espacio, potencia tu trabajo.",
      "perks": [
        {
          "icon": "◈",
          "text": "Productos de alta calidad"
        },
        {
          "icon": "⛟",
          "text": "Envíos a todo el país"
        },
        {
          "icon": "☎",
          "text": "Atención personalizada"
        }
      ],
      "cta_title": "¿Listo para transformar tu espacio?",
      "cta_label": "Cotizar por WhatsApp"
    }
  ],
  "footer": {
    "text": "PCX · Hecho en Bolivia · Cochabamba · Santa Cruz"
  },
  "guide": {
    "acero": "Para herramientas: talleres mecánicos, garajes, carpinterías y fábricas.",
    "armonia": "Para la casa y la oficina: escritorio y home office, cocina, entrada con llaves y bolsos, manualidades y costura, cuarto de los niños, baño y lavandería.",
    "sizes": [
      {
        "place": "Garaje de casa",
        "pick": "1 tablero grande (94x95 cm) o 2 medianos (61x95 cm)"
      },
      {
        "place": "Taller pequeño",
        "pick": "2 tableros grandes (94x95 cm)"
      },
      {
        "place": "Escobas, trapeadores, trapos o mochilas",
        "pick": "El tablero angosto (10x99 cm)"
      }
    ],
    "facts": [
      {
        "title": "Se montan uno al lado del otro",
        "text": "Puedes cubrir toda una pared y ampliar más adelante."
      },
      {
        "title": "Cada tablero soporta de 30 a 40 kg",
        "text": "Acero al carbono con pintura electrostática."
      },
      {
        "title": "No incluye tornillos ni tarugos",
        "text": "Dependen del tipo de pared. Los consigues en cualquier ferretería."
      }
    ]
  },
  "info": [
    {
      "q": "¿Hacen envíos?",
      "a": "A toda Bolivia. La mayoría llega al día siguiente. El envío lo paga el cliente y suele costar entre 40 y 60 Bs."
    },
    {
      "q": "¿Puedo recoger o pedir entrega en mi ciudad?",
      "a": "En Cochabamba y Santa Cruz puedes recoger tu pedido o pedir entrega dentro de la ciudad, que cuesta entre 30 y 65 Bs."
    },
    {
      "q": "¿Cómo pago?",
      "a": "Con QR o en efectivo. El pago se hace antes del envío."
    },
    {
      "q": "¿Dan factura?",
      "a": "Sí. Al armar tu pedido eliges primero si la necesitas y ves el precio que corresponde, con o sin factura."
    },
    {
      "q": "¿Y si algo llega dañado?",
      "a": "Te enviamos la pieza nueva."
    }
  ],
  "shipping": {
    "national": "40 a 60",
    "local": "30 a 65"
  },
  "hours": [
    {
      "days": "Lunes a jueves",
      "hours": "8:00 – 12:00 y 13:00 – 17:00"
    },
    {
      "days": "Viernes",
      "hours": "8:00 – 16:00"
    }
  ],
  "holidays": {
    "weeks": [
      {
        "title": "",
        "detail": ""
      },
      {
        "title": "",
        "detail": ""
      },
      {
        "title": "",
        "detail": ""
      },
      {
        "title": "",
        "detail": ""
      }
    ],
    "christmas_deadline": "",
    "acero_image": "",
    "armonia_image": ""
  }
};
