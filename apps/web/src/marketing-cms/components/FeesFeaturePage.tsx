import React from 'react';
import { FeatureStoryPage } from './FeatureStoryPage';
import { featureStories } from './featureStories';

export function FeesFeaturePage() {
  return <FeatureStoryPage story={featureStories['features-fees']} />;
}
