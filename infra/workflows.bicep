// Stage 2 (after the function code is published): the two Logic Apps, the Event Grid rule and the alert.
param location string = resourceGroup().location
param functionAppName string
param storageName string
param logsName string
@allowed([ 'Enabled', 'Disabled' ])
param scheduleState string = 'Enabled'
@description('Demo: every 5 minutes. Production example: { frequency: "Day", interval: 1, timeZone: "Turkey Standard Time", schedule: { hours: [23], minutes: [0] } }')
param recurrence object = { frequency: 'Minute', interval: 5 }

resource functionApp 'Microsoft.Web/sites@2023-12-01' existing = { name: functionAppName }
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' existing = { name: storageName }
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = { name: logsName }

var orderDefinition = json(replace(loadTextContent('../workflows/order-processing.json'), '__FUNCTION_APP_ID__', functionApp.id))
var reportDefinition = json(replace(loadTextContent('../workflows/reporting.json'), '__FUNCTION_APP_ID__', functionApp.id))

resource orderWorkflow 'Microsoft.Logic/workflows@2019-05-01' = {
  name: 'order-processing'
  location: location
  properties: { state: 'Enabled', definition: orderDefinition }
}

resource reportWorkflow 'Microsoft.Logic/workflows@2019-05-01' = {
  name: 'order-reporting'
  location: location
  properties: {
    state: scheduleState
    definition: union(reportDefinition, { triggers: { Schedule: { type: 'Recurrence', recurrence: recurrence } } })
  }
}

resource topic 'Microsoft.EventGrid/systemTopics@2022-06-15' = {
  name: 'order-files'
  location: location
  properties: { source: storage.id, topicType: 'Microsoft.Storage.StorageAccounts' }
}

// The rule: only new .json blobs in the "incoming" container start the order workflow.
// Reports go to another container, so the workflow can never trigger itself.
resource rule 'Microsoft.EventGrid/systemTopics/eventSubscriptions@2022-06-15' = {
  parent: topic
  name: 'new-order-file'
  properties: {
    destination: {
      endpointType: 'WebHook'
      properties: {
        endpointUrl: listCallbackUrl('${orderWorkflow.id}/triggers/manual', '2019-05-01').value
      }
    }
    filter: {
      includedEventTypes: [ 'Microsoft.Storage.BlobCreated' ]
      subjectBeginsWith: '/blobServices/default/containers/incoming/'
      subjectEndsWith: '.json'
    }
    eventDeliverySchema: 'EventGridSchema'
    retryPolicy: { maxDeliveryAttempts: 10, eventTimeToLiveInMinutes: 60 }
    deadLetterDestination: {
      endpointType: 'StorageBlob'
      properties: { resourceId: storage.id, blobContainerName: 'deadletter' }
    }
  }
}

resource orderLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'to-log-analytics'
  scope: orderWorkflow
  properties: {
    workspaceId: logs.id
    logs: [ { category: 'WorkflowRuntime', enabled: true } ]
  }
}
resource reportLogs 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'to-log-analytics'
  scope: reportWorkflow
  properties: {
    workspaceId: logs.id
    logs: [ { category: 'WorkflowRuntime', enabled: true } ]
  }
}

resource failedRuns 'Microsoft.Insights/metricAlerts@2018-03-01' = {
  name: 'order-workflow-failed-runs'
  location: 'global'
  properties: {
    severity: 2
    enabled: true
    scopes: [ orderWorkflow.id ]
    evaluationFrequency: 'PT5M'
    windowSize: 'PT5M'
    criteria: {
      'odata.type': 'Microsoft.Azure.Monitor.SingleResourceMultipleMetricCriteria'
      allOf: [
        {
          criterionType: 'StaticThresholdCriterion'
          name: 'RunsFailed'
          metricName: 'RunsFailed'
          operator: 'GreaterThan'
          threshold: 0
          timeAggregation: 'Total'
        }
      ]
    }
  }
}
