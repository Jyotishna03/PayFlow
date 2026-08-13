const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const swaggerUi = require('swagger-ui-express');
const YAML = require('yaml');
const fs = require('fs');
const path = require('path');

const paymentRoutes = require('./routes/payment.routes');
const userRoutes = require('./routes/user.routes');
const { errorMiddleware, notFoundMiddleware } = require('./middleware/error.middleware');

function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(morgan('dev'));

  app.get('/', (req, res) => {
    res.json({
      name: 'PayFlow API',
      description: 'Payment orchestration and transaction processing simulator',
      docs: '/api/v1/health',
    });
  });

  const openapiPath = path.join(__dirname, '../docs/openapi.yaml');
  const openapiSpec = YAML.parse(fs.readFileSync(openapiPath, 'utf8'));
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(openapiSpec));

  app.use('/api/v1', paymentRoutes);
  app.use('/api/v1', userRoutes);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}

module.exports = createApp;