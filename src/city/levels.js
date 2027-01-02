// Cloud City level data. Plain data only: no DOM, no three.
//
// A level stage ("build" or "incident") describes the winning design:
//   roles    { role: serviceId }  buildings the design needs
//   extras   { role: serviceId }  buildings an alternative design may add
//   needs    [{ options, at, reason, hint }]  each need is met by ANY one option;
//            an option is a list of [fromRole, toRole] roads that must all exist.
//   optional [[fromRole, toRole]] roads that are allowed but not required
//   share    [[roleA, roleB]]     roles one building may play together
// 'users' is the visitor entry. A CloudWatch building is allowed anywhere and needs no road.

const DOCS = {
  s3Lambda: 'https://docs.aws.amazon.com/lambda/latest/dg/with-s3.html',
  s3Events: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-how-to-event-types-and-destinations.html',
  lambdaAsync: 'https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html',
  sqsLambda: 'https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html',
  sqsScaling: 'https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-scaling.html',
  rekognitionQuotas: 'https://docs.aws.amazon.com/rekognition/latest/dg/limits.html',
  cloudFrontMethods: 'https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html',
  apiCache: 'https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-caching.html',
  conditions: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ConditionExpressions.html',
  athenaGlue: 'https://docs.aws.amazon.com/athena/latest/ug/glue-athena.html',
  partitions: 'https://docs.aws.amazon.com/athena/latest/ug/partitions.html',
  columnar: 'https://docs.aws.amazon.com/athena/latest/ug/columnar-storage.html',
  athenaMetrics: 'https://docs.aws.amazon.com/athena/latest/ug/query-metrics-viewing.html',
};

export const SERVICES = {
  'amazon-s3': { name: 'Amazon S3', short: 'S3', does: 'Stores files as objects in buckets.' },
  'aws-lambda': { name: 'AWS Lambda', short: 'Lambda', does: 'Runs your code when something happens, with no servers to manage.' },
  'amazon-dynamodb': { name: 'Amazon DynamoDB', short: 'DynamoDB', does: 'A key-value and document database for fast lookups and writes.' },
  'amazon-api-gateway': { name: 'Amazon API Gateway', short: 'API Gateway', does: 'The front door that receives API requests and passes them to your backend.' },
  'amazon-cloudfront': { name: 'Amazon CloudFront', short: 'CloudFront', does: 'Serves content from edge locations near visitors and can cache it.' },
  'amazon-simple-queue-service-sqs': { name: 'Amazon SQS', short: 'SQS', does: 'A queue that holds messages until a consumer is ready to take them.' },
  'amazon-rekognition': { name: 'Amazon Rekognition', short: 'Rekognition', does: 'Finds labels, text and faces in images and video.' },
  'aws-glue': { name: 'AWS Glue', short: 'Glue', does: 'Catalogs data and runs jobs that clean and reshape it.' },
  'amazon-athena': { name: 'Amazon Athena', short: 'Athena', does: 'Runs SQL queries directly on files stored in S3.' },
  'amazon-cloudwatch': { name: 'Amazon CloudWatch', short: 'CloudWatch', does: 'Collects metrics and logs and raises alarms.' },
  'amazon-ec2': { name: 'Amazon EC2', short: 'EC2', does: 'Rents virtual servers that you set up and look after.' },
};

const S3 = 'amazon-s3';
const LAMBDA = 'aws-lambda';
const DDB = 'amazon-dynamodb';
const APIGW = 'amazon-api-gateway';
const CDN = 'amazon-cloudfront';
const SQS = 'amazon-simple-queue-service-sqs';
const REKOGNITION = 'amazon-rekognition';
const GLUE = 'aws-glue';
const ATHENA = 'amazon-athena';
const CLOUDWATCH = 'amazon-cloudwatch';
const EC2 = 'amazon-ec2';

const pad = (id, x, z, label, stage = 'build') => ({ id, x, z, label, stage });

const EC2_DECOY = 'EC2 could run this code, but then you patch, scale and pay for servers yourself. Tonight the crew wants nothing to look after.';

const photo = {
  id: 'photo',
  title: 'Photo Booth Rush',
  district: 'Snapshot Pier',
  goal: 'Visitors upload ride photos. Label each one and save the labels, with no servers to look after.',
  intro: 'Kiro here! The photo booth is opening. Every snapshot needs to be stored, looked at and its labels written down. Put up the buildings, join them in the direction the work moves, then open the gates.',
  palette: [S3, LAMBDA, REKOGNITION, DDB, SQS, CDN, EC2, ATHENA, CLOUDWATCH],
  topics: /serverless|image|photo/i,
  users: { x: -8.5, z: 8 },
  pads: [
    pad('photo-1', -6, 1, 'Pier plot'),
    pad('photo-2', -1, -3, 'Fountain plot'),
    pad('photo-3', 5, -6, 'Lighthouse plot'),
    pad('photo-4', 6, 2, 'Carousel plot'),
    pad('photo-5', -1, 4, 'Boardwalk plot', 'incident'),
    pad('photo-6', -7, -6, 'Quiet plot', 'incident'),
  ],
  source: DOCS.s3Lambda,
  sources: [DOCS.s3Lambda, DOCS.lambdaAsync, DOCS.s3Events, DOCS.sqsLambda, DOCS.sqsScaling, DOCS.rekognitionQuotas],
  recap: 'Photos land in S3. S3 sends an event to SQS, and Lambda polls the queue at a capped concurrency. Lambda asks Rekognition for labels (Rekognition reads the image from S3) and writes them to DynamoDB. In a real system also add a dead-letter queue, and make the function safe to run twice on the same photo.',
  decoys: {
    [SQS]: 'A queue has a place later, maybe. For opening time, let S3 tell Lambda about each upload directly and use your plots for the four jobs: store, run code, look, record.',
    [CDN]: 'CloudFront can sit in front of uploads, but it cannot replace storing, running code, reading the photo or saving labels.',
    [EC2]: EC2_DECOY,
    [ATHENA]: 'Athena runs SQL over files that already exist in S3. It does not look inside photos or react to an upload.',
  },
  wrong: {
    [`users>${LAMBDA}`]: 'Sending whole photos straight into a function runs into request size limits. Let the booth upload to S3 and let the upload wake Lambda.',
    [`users>${DDB}`]: 'DynamoDB items max out at 400 KB, too small for ride photos. Files belong in S3.',
    [`users>${REKOGNITION}`]: 'If visitors call Rekognition themselves, nothing keeps the photo or records the answer. Upload to S3 first.',
    [`${S3}>${REKOGNITION}`]: 'S3 event notifications cannot call Rekognition. They can go to Lambda, SQS, SNS or EventBridge, so your code has to do the asking.',
    [`${S3}>${DDB}`]: 'S3 cannot write a row in DynamoDB by itself. Something has to run code in between.',
    [`${REKOGNITION}>${DDB}`]: 'Rekognition hands its answer back to whoever called it. It does not write to DynamoDB, so draw that road from Lambda.',
    [`${SQS}>${REKOGNITION}`]: 'A queue only holds messages. Lambda has to poll them and call Rekognition.',
    [`${LAMBDA}>${SQS}`]: 'The queue is meant to catch upload events before Lambda works on them, so S3 should send to it.',
  },
  stages: {
    build: {
      target: 8,
      roles: { store: S3, fn: LAMBDA, eye: REKOGNITION, table: DDB },
      extras: { cdn: CDN },
      needs: [
        { options: [[['users', 'store']], [['users', 'cdn'], ['cdn', 'store']]], at: 'users', reason: 'The photos have nowhere to land. Visitors need a road to S3.', hint: 'Start with the upload: visitors to the file store (S3).' },
        { options: [[['store', 'fn']]], at: 'store', reason: 'Photos pile up in the bucket and nothing notices. An S3 event notification can invoke Lambda for each new upload.', hint: 'An upload in S3 can wake code. Draw S3 to Lambda.' },
        { options: [[['fn', 'eye']]], at: 'fn', reason: 'The function woke up but never looks at the photo. It has to ask Rekognition.', hint: 'Lambda asks the service that can see. Draw Lambda to Rekognition.' },
        { options: [[['fn', 'table']]], at: 'fn', reason: 'The labels arrive and vanish. The function has to write them somewhere: DynamoDB.', hint: 'Save the answer: draw Lambda to DynamoDB.' },
      ],
      optional: [['fn', 'store'], ['eye', 'store']],
      missing: {
        store: 'There is no file store. Photos are files, and files go in S3.',
        fn: 'Nothing runs your code. Place Lambda to react to uploads.',
        eye: 'Nobody can look at the photos. Rekognition finds labels in images.',
        table: 'There is nowhere to keep the labels. DynamoDB is a good home for one record per photo.',
      },
      success: 'Every snapshot got its labels. Lovely work!',
    },
    // Surge. An S3 event invokes Lambda asynchronously; a function error is retried twice by
    // default, then the event is discarded unless captured.
    // https://docs.aws.amazon.com/lambda/latest/dg/invocation-async-error-handling.html
    // Rekognition has per-second quotas and recommends a queue to smooth spikes.
    // https://docs.aws.amazon.com/rekognition/latest/dg/limits.html
    // Fix: S3 -> standard SQS queue (S3 cannot notify FIFO queues), polled by Lambda with a
    // maximum concurrency on the event source mapping.
    // https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-scaling.html
    incident: {
      target: 20,
      roles: { store: S3, queue: SQS, fn: LAMBDA, eye: REKOGNITION, table: DDB },
      extras: { cdn: CDN },
      needs: [
        { options: [[['users', 'store']], [['users', 'cdn'], ['cdn', 'store']]], at: 'users', reason: 'Uploads no longer reach S3.', hint: 'Visitors still upload to S3.' },
        { options: [[['store', 'queue']]], at: 'store', reason: 'New uploads are not entering the waiting line. Send the S3 event notification to the queue.', hint: 'Let S3 drop each upload event into the queue: S3 to SQS.' },
        { options: [[['queue', 'fn']]], at: 'queue', reason: 'The queue fills and nothing takes from it. Connect it to Lambda, which polls the queue.', hint: 'Draw SQS to Lambda. Lambda does the polling; the arrow shows where messages go.' },
        { options: [[['fn', 'eye']]], at: 'fn', reason: 'The function never asks Rekognition about the photo.', hint: 'Keep the road from Lambda to Rekognition.' },
        { options: [[['fn', 'table']]], at: 'fn', reason: 'Labels are not being saved.', hint: 'Keep the road from Lambda to DynamoDB.' },
      ],
      optional: [['fn', 'store'], ['eye', 'store']],
      missing: {
        queue: 'Photos still arrive faster than Rekognition will accept them, and failed events get dropped after retries. Add a waiting line on a new plot: Amazon SQS.',
        store: 'The file store is gone. Put S3 back.',
        fn: 'Lambda is gone. Something has to take photos from the line.',
        eye: 'Rekognition is gone. Put it back so photos get labels.',
        table: 'The label store is gone. Put DynamoDB back.',
      },
      wrong: {
        [`${S3}>${LAMBDA}`]: 'Photos are still taking the direct road to Lambda and skipping the waiting line. Remove the S3 to Lambda road.',
      },
      success: 'The line absorbed the rush. Lambda took photos at a pace Rekognition could handle, and anything that failed went back in the line to be tried again.',
    },
  },
  surge: {
    at: 'fn',
    dropped: 12,
    reason: 'Rekognition has a per-second request quota. The surge gets calls throttled, the function errors, and after two retries Lambda discards the event.',
    text: 'Fireworks! Everyone is uploading at once. Rekognition only accepts so many requests per second, so calls are being throttled and photos are getting lost. Lambda retries an S3 event twice, then drops it. How can the photos wait their turn?',
  },
};

const tickets = {
  id: 'tickets',
  title: 'Ticket Tower',
  district: 'Showtime Square',
  goal: 'Let visitors check show times and book seats through an API, with no servers to look after.',
  intro: 'The box office is yours! Visitors ask for show times and book seats from their phones. Give them a front door, some code and a place to keep bookings.',
  palette: [APIGW, LAMBDA, DDB, CDN, SQS, EC2, S3, CLOUDWATCH],
  topics: /serverless|dynamodb|api/i,
  users: { x: -8.5, z: 8 },
  pads: [
    pad('tickets-1', -6, 1, 'Gate plot'),
    pad('tickets-2', -1, -3, 'Stage plot'),
    pad('tickets-3', 5, -6, 'Clocktower plot'),
    pad('tickets-4', -1, 4, 'Plaza plot', 'incident'),
    pad('tickets-5', 6, 2, 'Garden plot', 'incident'),
  ],
  source: 'https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-dynamo-db.html',
  sources: ['https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-dynamo-db.html', DOCS.cloudFrontMethods, DOCS.apiCache, DOCS.conditions],
  recap: 'CloudFront answers repeat show-time reads (GET) from its cache for as long as you allow, and passes bookings (POST) through to API Gateway, which invokes Lambda. Cached seat counts can be slightly old, so the booking itself writes to DynamoDB with a condition expression: a second booking or second scan of the same seat is rejected. API Gateway REST APIs also offer their own response cache as a stage setting.',
  decoys: {
    [CDN]: 'CloudFront could sit out front, but opening night needs the three basics first: a front door, code and a database.',
    [SQS]: 'A queue is good for work that can finish later. A visitor asking for show times is waiting for the answer right now.',
    [EC2]: EC2_DECOY,
    [S3]: 'S3 keeps files. Bookings change seat by seat and must be checked as they are written, which suits a database.',
  },
  wrong: {
    [`users>${LAMBDA}`]: 'Lambda function URLs do exist, but this box office wants one API front door with routes and throttling: send visitors to API Gateway.',
    [`users>${DDB}`]: 'Visitors should not talk to your database directly. Your code needs to check the request first.',
    [`${APIGW}>${DDB}`]: 'API Gateway can integrate with DynamoDB directly, but this booking has rules to check. Put Lambda in between.',
    [`${CDN}>${DDB}`]: 'CloudFront cannot query a DynamoDB table. It forwards web requests to an origin such as your API.',
    [`${CDN}>${LAMBDA}`]: 'That would skip your API front door. Point CloudFront at API Gateway.',
    [`${APIGW}>${CDN}`]: 'The cache has to be in front of the API to spare it. Visitors go to CloudFront, then CloudFront goes to API Gateway.',
    [`${SQS}>${LAMBDA}`]: 'A queue cannot answer a visitor who is waiting for show times.',
    [`${APIGW}>${SQS}`]: 'Queuing requests does not answer a waiting visitor. These are repeat reads, so remember the answer instead.',
  },
  stages: {
    build: {
      target: 8,
      roles: { api: APIGW, fn: LAMBDA, table: DDB },
      extras: {},
      needs: [
        { options: [[['users', 'api']]], at: 'users', reason: 'Visitors are milling around with no front door. Connect them to API Gateway.', hint: 'Visitors need a front door: draw them to API Gateway.' },
        { options: [[['api', 'fn']]], at: 'api', reason: 'Requests reach the front door and stop. API Gateway has nothing to invoke.', hint: 'The front door hands each request to code: API Gateway to Lambda.' },
        { options: [[['fn', 'table']]], at: 'fn', reason: 'The code has no memory of shows or seats. Connect it to DynamoDB.', hint: 'Seats have to be kept somewhere: Lambda to DynamoDB.' },
      ],
      optional: [],
      missing: {
        api: 'There is no front door for the booking app. Place API Gateway.',
        fn: 'Nothing checks or handles a request. Place Lambda.',
        table: 'Seats and bookings have nowhere to live. Place DynamoDB.',
      },
      success: 'Tickets are selling and every booking is saved.',
    },
    // Repeated reads. CloudFront caches GET and HEAD responses (subject to the cache policy)
    // and forwards POST to the origin without caching it.
    // https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html
    // Overselling is prevented by a conditional write, not by the cache.
    // https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Expressions.ConditionExpressions.html
    incident: {
      target: 20,
      roles: { cdn: CDN, api: APIGW, fn: LAMBDA, table: DDB },
      extras: {},
      needs: [
        { options: [[['users', 'cdn']]], at: 'users', reason: 'Visitors are not passing the cache. Send them to CloudFront first.', hint: 'Put the cache where visitors arrive: visitors to CloudFront.' },
        { options: [[['cdn', 'api']]], at: 'cdn', reason: 'CloudFront has no origin to ask when it has no cached answer, and bookings cannot get through. Connect it to API Gateway.', hint: 'CloudFront forwards what it cannot answer: CloudFront to API Gateway.' },
        { options: [[['api', 'fn']]], at: 'api', reason: 'API Gateway no longer invokes the code.', hint: 'Keep the road from API Gateway to Lambda.' },
        { options: [[['fn', 'table']]], at: 'fn', reason: 'The code cannot reach the bookings.', hint: 'Keep the road from Lambda to DynamoDB.' },
      ],
      optional: [],
      missing: {
        cdn: 'The same show-times question is still running your code and reading the table every time. Add something that remembers the answer near visitors: CloudFront.',
        api: 'The API front door is gone. Put API Gateway back for bookings.',
        fn: 'Lambda is gone. Bookings need their rules checked.',
        table: 'The bookings table is gone. Put DynamoDB back.',
      },
      wrong: {
        [`users>${APIGW}`]: 'Some visitors still walk straight to API Gateway and miss the cache. Remove that road so they arrive through CloudFront.',
      },
      success: 'Repeat show-time requests are now answered from the cache, while bookings still go through to your code.',
    },
  },
  surge: {
    at: 'fn',
    dropped: 9,
    reason: 'Thousands of visitors keep asking for the same show times. Every request runs the code and reads the table again.',
    text: 'The headline act is announced! Everyone is refreshing the same show-times page, again and again. Your code is reading the same answer from the table every single time. Can something remember it closer to the crowd?',
  },
};

const crowd = {
  id: 'crowd',
  title: 'Crowd Control',
  district: 'Coaster Ridge',
  goal: 'Keep the ride logs and let the park team ask SQL questions about queues, with no database servers.',
  intro: 'Every ride sends us log files, and the crew wants to know which queues are longest. Keep the logs, describe them in a catalog and let someone ask in SQL. Arrows here follow the data from the rides to the answers.',
  palette: [S3, GLUE, ATHENA, CLOUDWATCH, LAMBDA, DDB, SQS, EC2],
  topics: /athena|glue|data lake|analytics/i,
  users: { x: -8.5, z: 8 },
  pads: [
    pad('crowd-1', -6, 1, 'Station plot'),
    pad('crowd-2', -1, -3, 'Loop plot'),
    pad('crowd-3', 5, -6, 'Summit plot'),
    pad('crowd-4', -1, 4, 'Tunnel plot', 'incident'),
    pad('crowd-5', 6, 2, 'Drop plot', 'incident'),
    pad('crowd-6', -7, -6, 'Lookout plot', 'incident'),
  ],
  source: DOCS.athenaGlue,
  sources: [DOCS.athenaGlue, DOCS.partitions, DOCS.columnar, DOCS.athenaMetrics],
  recap: 'Raw ride logs stay in S3. A Glue job rewrites them as Parquet, partitioned by date, in a second S3 location. The Glue Data Catalog describes that tidy table, and Athena looks it up there and reads the files from S3. Queries that filter on the date and pick only the columns they need scan less data, so they run faster and cost less. CloudWatch can track how many bytes each query scans.',
  decoys: {
    [LAMBDA]: 'Lambda could pass logs along, but it is not the catalog or the SQL engine this mission needs on these plots.',
    [DDB]: 'DynamoDB is built for fast lookups by key, not for ad hoc SQL over piles of log files.',
    [SQS]: 'A queue holds messages until something takes them. It is not a place to keep and query history.',
    [EC2]: 'You could run your own database on EC2, but then you manage the server. Athena queries the files where they already are.',
  },
  wrong: {
    [`users>${ATHENA}`]: 'Rides cannot send logs to Athena. Athena reads files that are already in S3.',
    [`users>${GLUE}`]: 'Glue is not the inbox for ride logs. Land the files in S3 first.',
    [`${S3}>${DDB}`]: 'These logs do not need copying into a database. Athena can query them in S3.',
  },
  stages: {
    build: {
      target: 8,
      roles: { raw: S3, catalog: GLUE, athena: ATHENA },
      extras: { writer: LAMBDA },
      needs: [
        { options: [[['users', 'raw']], [['users', 'writer'], ['writer', 'raw']]], at: 'users', reason: 'Ride logs are blowing away. They need a road into S3.', hint: 'First keep the logs: visitors to S3.' },
        { options: [[['raw', 'catalog']], [['catalog', 'raw']]], at: 'raw', reason: 'The files are there but nothing describes their columns. A Glue crawler can read them and write a table definition to the Data Catalog.', hint: 'Describe the files: join S3 and Glue.' },
        { options: [[['catalog', 'athena']], [['athena', 'catalog']]], at: 'catalog', reason: 'Athena has no table to query. It looks up table definitions in the Glue Data Catalog.', hint: 'Let Athena find the table: join Glue and Athena.' },
      ],
      // Athena reads the files from S3 itself, using the location stored in the catalog.
      // https://docs.aws.amazon.com/athena/latest/ug/glue-athena.html
      optional: [['raw', 'athena'], ['athena', 'raw']],
      missing: {
        raw: 'The logs have nowhere to stay. Place S3.',
        catalog: 'Nothing records what the columns are. Place AWS Glue for the Data Catalog.',
        athena: 'Nobody can ask a question. Place Athena.',
      },
      success: 'The crew asked which queue is longest and got an answer from plain files.',
    },
    // Growing scans. Partitioning by date and using a columnar format (Parquet) reduce the
    // data Athena reads. https://docs.aws.amazon.com/athena/latest/ug/partitions.html
    // https://docs.aws.amazon.com/athena/latest/ug/columnar-storage.html
    incident: {
      target: 20,
      roles: { raw: S3, job: GLUE, tidy: S3, catalog: GLUE, athena: ATHENA },
      extras: { writer: LAMBDA },
      share: [['job', 'catalog']],
      keep: [['catalog', 'athena']],
      needs: [
        { options: [[['users', 'raw']], [['users', 'writer'], ['writer', 'raw']]], at: 'users', reason: 'New logs no longer reach the raw store.', hint: 'Rides keep writing to the raw S3 store.' },
        { options: [[['raw', 'job']], [['job', 'raw']]], at: 'raw', reason: 'The raw pile is not being cleaned up. A Glue job needs to read it.', hint: 'Feed a Glue job from the raw logs: raw S3 to the new Glue.' },
        { options: [[['job', 'tidy']]], at: 'job', reason: 'No Glue job is writing a tidy Parquet copy yet. Draw a road from the job to a second S3 store.', hint: 'The job writes a tidy copy: Glue to a second S3.' },
        {
          options: [[['tidy', 'catalog']], [['catalog', 'tidy']], [['job', 'catalog'], ['tidy', 'athena']], [['job', 'catalog'], ['athena', 'tidy']]],
          at: 'tidy',
          reason: 'The catalog does not describe the tidy files yet, so Athena cannot use them.',
          hint: 'Catalog the tidy copy: second S3 to the catalog Glue.',
        },
        { options: [[['catalog', 'athena']], [['athena', 'catalog']]], at: 'catalog', reason: 'Athena cannot find the tidy table in the catalog.', hint: 'Athena asks the catalog: join that Glue to Athena.' },
      ],
      optional: [['tidy', 'athena'], ['athena', 'tidy']],
      missing: {
        raw: 'The raw log store is gone. Put S3 back.',
        job: 'Nothing is reshaping the logs. Add a Glue job.',
        tidy: 'Athena is still scanning every raw file. Add a second S3 store for a tidy copy partitioned by date, and a Glue job to fill it.',
        catalog: 'The Data Catalog is gone. Athena needs table definitions from Glue.',
        athena: 'Athena is gone. Put it back so the crew can ask.',
      },
      wrong: {
        [`${S3}>${ATHENA}`]: 'Athena is still fed straight from the raw pile. Point it at the tidy copy and remove this road.',
        [`${ATHENA}>${S3}`]: 'Athena is still reading the raw pile. Point it at the tidy copy and remove this road.',
        [`${S3}>${GLUE}`]: 'The catalog still describes the raw pile, so Athena would keep scanning it. Remove that road: raw logs feed the job, and the tidy copy feeds the catalog.',
        [`${GLUE}>${S3}`]: 'The catalog still describes the raw pile, so Athena would keep scanning it. Remove that road.',
      },
      success: 'Same question, far less reading. Athena now skips the dates and columns it does not need.',
    },
  },
  surge: {
    at: 'athena',
    dropped: 7,
    reason: 'Months of raw JSON files have piled up. Each question scans all of them, so it gets slower and costs more every day.',
    text: 'Season passes sold out and the logs have piled up for months. Every question about today reads every file ever written, so answers crawl and the bill climbs. Can we keep the raw logs but give Athena a tidier copy, sorted by date?',
  },
};

export const LEVELS = [photo, tickets, crowd];

export const OPTIONAL_SERVICE = CLOUDWATCH;
