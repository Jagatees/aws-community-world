// Short, local simulations. These choices model service roles, not an AWS deployment.
export const CHALLENGES = [
  {
    id: 'camera', title: 'Photo booth', topic: 'Image recognition', color: '#54ebcd',
    goal: 'Tag a carnival photo automatically when it arrives.',
    topics: /visual asset|image (?:recognition|analysis)|video (?:analysis|understanding)|rekognition|^amazon s3 workshop/i,
    source: 'https://docs.aws.amazon.com/rekognition/latest/dg/labels-detect-labels-image.html',
    steps: [
      {
        prompt: 'Where should the booth store each original photo as an object?',
        choices: ['amazon-dynamodb', 'amazon-s3', 'aws-lambda'], answer: 'amazon-s3',
        why: 'S3 stores the image as an object in a bucket. An upload can also trigger the next step.',
        hints: ['DynamoDB is useful for photo metadata. Keep the original image in object storage.', null, 'Lambda runs code. It needs somewhere durable to read the photo from.'],
      },
      {
        prompt: 'A photo arrives. What can run your code in response to the S3 event?',
        choices: ['aws-lambda', 'amazon-cloudfront', 'amazon-athena'], answer: 'aws-lambda',
        why: 'S3 can invoke a Lambda function. The function gets the bucket and key and can ask for labels.',
        hints: [null, 'CloudFront helps deliver content to viewers. Look for a function that handles uploads.', 'Athena runs queries over data. This step needs an event handler.'],
      },
      {
        prompt: 'Which service can detect objects in the photo using a built-in label detector?',
        choices: ['amazon-transcribe', 'amazon-translate', 'amazon-rekognition'], answer: 'amazon-rekognition',
        why: 'Rekognition DetectLabels identifies objects and concepts in an image and returns confidence scores.',
        hints: ['Transcribe turns speech into text. This input is a still image.', 'Translate works with written languages. Look for image recognition.', null],
      },
    ],
  },
  {
    id: 'tickets', title: 'Ticket booth', topic: 'Serverless APIs', color: '#ffb466',
    goal: 'Issue a ride ticket and look it up by its number.',
    topics: /serverless patterns|api gateway|^amazon dynamodb|^aws 101 - nosql/i,
    source: 'https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-dynamo-db.html',
    steps: [
      {
        prompt: 'Which managed service gives the booth a POST /tickets route for its HTTP API?',
        choices: ['amazon-route-53', 'amazon-cloudwatch', 'amazon-api-gateway'], answer: 'amazon-api-gateway',
        why: 'API Gateway matches an HTTP request to a route and sends it to the configured backend.',
        hints: ['Route 53 resolves domain names. Your booth needs to handle an HTTP method and path.', 'CloudWatch can show request metrics. It does not host your API routes.', null],
      },
      {
        prompt: 'Where can your validation function run on each request without managing a server?',
        choices: ['amazon-ec2', 'aws-lambda', 'amazon-s3'], answer: 'aws-lambda',
        why: 'Lambda runs your handler on demand. It can validate a booking and generate a unique ticket ID.',
        hints: ['An EC2 instance can host an app, but here you want AWS to manage the servers for each function invocation.', null, 'S3 stores objects. You need compute to validate the request.'],
      },
      {
        prompt: 'Which managed key-value database can fetch a ticket by its exact ID at the gate?',
        choices: ['amazon-dynamodb', 'amazon-athena', 'amazon-cloudfront'], answer: 'amazon-dynamodb',
        why: 'DynamoDB can read a single item by primary key. A ticket ID makes a useful lookup key.',
        hints: [null, 'Athena is a query engine for analysis. Gate staff need one record by key.', 'CloudFront caches and delivers content. The booth still needs a database of issued tickets.'],
      },
    ],
  },
  {
    id: 'stats', title: 'Crowd counter', topic: 'Data analytics', color: '#adacff',
    goal: 'Find the busiest ride from a folder of entry logs.',
    topics: /athena|^aws glue|data lake day|data engineering/i,
    source: 'https://docs.aws.amazon.com/athena/latest/ug/schema-crawlers.html',
    steps: [
      {
        prompt: 'Which object store can hold the raw CSV files from every ride in one bucket?',
        choices: ['amazon-s3', 'amazon-api-gateway', 'aws-glue'], answer: 'amazon-s3',
        why: 'S3 stores the raw files together. You can keep each day’s logs under a separate prefix.',
        hints: [null, 'API Gateway can receive requests, but it does not keep your CSV archive.', 'Glue can catalog the files. First they need an object storage location.'],
      },
      {
        prompt: 'Which service has a crawler that infers the columns and registers a table?',
        choices: ['amazon-cloudwatch', 'amazon-dynamodb', 'aws-glue'], answer: 'aws-glue',
        why: 'A Glue crawler inspects files and records their schema in the Glue Data Catalog. The files stay in S3.',
        hints: ['CloudWatch monitors applications. You need a data catalog crawler.', 'DynamoDB stores items by key. This step should discover a table over files in S3.', null],
      },
      {
        prompt: 'Which query service runs SQL over the cataloged files in S3?',
        choices: ['amazon-rekognition', 'amazon-athena', 'amazon-route-53'], answer: 'amazon-athena',
        why: 'Athena reads the table definition and queries S3 directly. GROUP BY ride and COUNT(*) give entries per ride.',
        hints: ['Rekognition analyzes images and video. Here the input is structured text.', null, 'Route 53 answers DNS requests. Look for a SQL query engine.'],
      },
    ],
  },
];

const labels = ['Balloon', 'Cloud', 'Star'];
const rides = ['Ferris wheel', 'Carousel', 'Bumper cars', 'Coaster'];
const logs = [
  { period: 'Morning', counts: [36, 84, 27, 49] },
  { period: 'Afternoon', counts: [56, 72, 98, 107] },
  { period: 'Evening', counts: [124, 51, 73, 89] },
];

// A single sample drives both the accessible result and the 3D output on the desk.
export function practiceRun(id, turn) {
  if (id === 'camera') {
    const label = labels[turn % labels.length];
    return {
      label, action: 'Take another photo', title: 'Label detected · ' + label,
      detail: `S3 received photo-${turn + 1}.jpg. The upload triggered Lambda, which asked Rekognition to identify the subject.`,
    };
  }
  if (id === 'tickets') {
    const ticket = '#' + String(Math.floor(turn / 3) + 1).padStart(3, '0');
    const scan = turn % 3;
    return {
      ticket, scan, action: ['Scan ticket', 'Scan it again', 'Issue next ticket'][scan],
      title: ticket + ' · ' + ['Ready to scan', 'Admit one', 'Already used'][scan],
      detail: [
        'API Gateway routed POST /tickets to Lambda. The function saved a new ticket in DynamoDB.',
        'Lambda checked the ID and marked the ticket used with a conditional update in DynamoDB.',
        'This ticket is already marked used. The same condition prevented a second entry.',
      ][scan],
    };
  }
  const { period, counts } = logs[turn % logs.length];
  const most = Math.max(...counts);
  return {
    counts, action: 'Query ' + logs[(turn + 1) % logs.length].period.toLowerCase() + ' logs',
    title: period + ' · ' + rides[counts.indexOf(most)] + ' wins',
    detail: 'Athena counted entries in the S3 logs using the Glue table. ' + rides.map((ride, i) => ride + ' ' + counts[i]).join(', ') + '.',
  };
}

export const LEVEL_COLORS = { 100: '#52eac0', 200: '#72d8ff', 300: '#ffbd60', 400: '#ff82a9' };

export function inLearningOrder(a, b) {
  return (Number(a.level) || Infinity) - (Number(b.level) || Infinity)
    || (a.durationHours ?? Infinity) - (b.durationHours ?? Infinity)
    || Number(b.sandboxAvailable) - Number(a.sandboxAvailable)
    || a.title.localeCompare(b.title);
}

export function workshopTime(item) {
  return item.durationHours > 0 ? item.durationHours + (item.durationHours === 1 ? ' hour' : ' hours') : 'Time not listed';
}

export function workshopBrief(item) {
  return [item.level ? 'Level ' + item.level : 'Level not listed', workshopTime(item), item.sandboxAvailable && 'Sandbox available'].filter(Boolean).join(' · ');
}

export function challengeWorkshops(challenge, workshops) {
  const services = new Set(challenge.steps.map(step => step.answer));
  const overlap = item => item.serviceIds.filter(id => services.has(id)).length;
  // Title relevance matters more than coincidental use of a common service.
  // Fall back to service overlap if the live catalog no longer has a close match.
  const score = item => (challenge.topics.test(item.title) ? 10 : 0) + overlap(item);
  return workshops.filter(overlap).sort((a, b) => score(b) - score(a) || inLearningOrder(a, b)).slice(0, 3);
}

export function nearbyOpenShops(id, shops) {
  const origin = shops.find(shop => shop.id === id);
  if (!origin) return [];
  const distance = shop => Math.hypot(shop.x - origin.x, shop.z - origin.z);
  const rank = shop => shop.streetId === origin.streetId ? 0 : shop.categories.some(c => origin.categories.includes(c)) ? 1 : 2;
  return shops.filter(shop => shop.count && shop.id !== id)
    .sort((a, b) => rank(a) - rank(b) || distance(a) - distance(b) || b.count - a.count).slice(0, 3);
}

export const PASSPORT_KEY = 'aws-community-world.workshops.v1';
export function readPassport(raw, catalog) {
  let data;
  try { data = JSON.parse(raw); } catch { /* Ignore broken or older local data. */ }
  const current = new Set(catalog.workshops.map(item => item.id));
  const list = (key, valid = current) => Array.isArray(data?.[key])
    ? [...new Set(data[key].filter(id => valid.has(id)))] : [];
  return {
    saved: list('saved'), completed: list('completed'), cleanup: list('cleanup'), recent: list('recent').slice(0, 12),
    stamps: list('stamps', new Set(CHALLENGES.map(item => item.id))),
  };
}

export function updatePassport(data, key, id) {
  const list = data[key], rest = list.filter(item => item !== id);
  if (key === 'recent') return { ...data, recent: [id, ...rest].slice(0, 12) };
  if (key === 'stamps' && list.includes(id)) return data;
  return { ...data, [key]: list.includes(id) ? rest : [id, ...list] };
}
