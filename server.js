// backend/server.js
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const axios = require('axios');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);

const app = express();
const PORT = process.env.PORT || 3001;

// Permitir solicitudes desde tu frontend (Netlify)
app.use(cors({
  origin: [
    'http://localhost:3000',        // para pruebas locales
    'https://your-netlify-site.netlify.app'  // ¡cambia esto luego!
  ]
}));
app.use(express.json());
app.use(express.raw({ type: 'application/json' })); // para webhooks

// 🟢 RUTA 1: Obtener productos de Printful
app.get('/api/products', async (req, res) => {
  try {
    const response = await axios.get('https://api.printful.com/store/products', {
      headers: { Authorization: `Bearer ${process.env.PRINTFUL_API_KEY}` }
    });

    // Transformar los datos de Printful a tu formato
    const products = response.data.result.map(item => {
      const variant = item.product.variants[0]; // tomamos la primera variante
      return {
        id: item.id.toString(),
        title: item.product.name,
        collection: item.sync_product.name || 'uncategorized',
        models: {
          // Aquí mapearías variantes por modelo... (simplificamos)
          gen1: item.thumbnail_url,
          gen2: item.thumbnail_url,
          gen3: item.thumbnail_url,
          pro1: item.thumbnail_url,
          pro2: item.thumbnail_url
        }
      };
    });

    // Agrupar por colección
    const collections = {
      ultimos: [],
      vendidos: [],
      tendencias: [],
      community: [],
      uncategorized: []
    };

    products.forEach(p => {
      if (p.collection.includes('Últimos') || p.collection.includes('ultimos')) {
        collections.ultimos.push(p);
      } else if (p.collection.includes('Vendidos') || p.collection.includes('vendidos')) {
        collections.vendidos.push(p);
      } else if (p.collection.includes('Tendencias') || p.collection.includes('tendencias')) {
        collections.tendencias.push(p);
      } else if (p.collection.includes('Community') || p.collection.includes('community')) {
        collections.community.push(p);
      } else {
        collections.uncategorized.push(p);
      }
    });

    res.json(collections);
  } catch (error) {
    console.error('Error al obtener productos:', error.message);
    res.status(500).json({ error: 'No se pudieron cargar los productos' });
  }
});

// 🟢 RUTA 2: Crear sesión de pago en Stripe
app.post('/api/create-checkout-session', async (req, res) => {
  const { priceId, productId } = req.body;

  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [{
        price: priceId,
        quantity: 1,
      }],
      mode: 'payment',
      success_url: 'https://your-netlify-site.netlify.app/success',
      cancel_url: 'https://your-netlify-site.netlify.app/cancel',
      metadata: { productId }
    });

    res.json({ id: session.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 🟢 RUTA 3: Webhook de Stripe (cuando se paga)
app.post('/webhook/stripe', async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.log('Webhook error:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  // Manejar el evento de pago exitoso
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const productId = session.metadata?.productId;

    console.log('✅ Pago recibido. Producto ID:', productId);
    
    // Aquí crearías la orden en Printful
    // (por ahora solo registramos en consola)
    
    // Respuesta rápida para que Stripe no reenvíe el webhook
    res.json({ received: true });
    
    // En segundo plano: crear orden en Printful
    setTimeout(async () => {
      try {
        // Ejemplo de creación de orden (ajustar según tus productos)
        const orderData = {
          recipient: {
            name: session.customer_details.name,
            address1: session.customer_details.address.line1,
            city: session.customer_details.address.city,
            state_code: session.customer_details.address.state,
            country_code: session.customer_details.address.country,
            zip: session.customer_details.address.postal_code
          },
          items: [{
            external_id: productId, // debe coincidir con tu producto en Printful
            quantity: 1
          }]
        };

        await axios.post('https://api.printful.com/orders', orderData, {
          headers: { Authorization: `Bearer ${process.env.PRINTFUL_API_KEY}` }
        });
        console.log('📦 Orden enviada a Printful');
      } catch (printfulError) {
        console.error('❌ Error al crear orden en Printful:', printfulError.message);
      }
    }, 1000);
  } else {
    res.json({ received: true });
  }
});

// Iniciar servidor
app.listen(PORT, () => {
  console.log(`🚀 Backend corriendo en http://localhost:${PORT}`);
});