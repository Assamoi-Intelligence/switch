INSERT INTO participants (id, name, keycloak_client_id, webhook_url) VALUES
    ('wave',    'Wave (simulé)',         'participant-wave',    'http://partner-sim:4000/webhooks/wave'),
    ('orange',  'Orange Money (simulé)', 'participant-orange',  'http://partner-sim:4000/webhooks/orange'),
    ('ecobank', 'Ecobank (simulé)',      'participant-ecobank', 'http://partner-sim:4000/webhooks/ecobank');

INSERT INTO cycles (status) VALUES ('OPEN');