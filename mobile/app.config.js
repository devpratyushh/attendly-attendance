module.exports = ({config}) => {
  const student = process.env.EXPO_PUBLIC_ATTENDLY_VARIANT === 'student';
  return {
    ...config,
    name: student ? 'Attendly Student' : 'Attendly',
    version: '1.1.0',
    ios: {
      ...config.ios,
      bundleIdentifier: student ? 'app.attendly.student' : 'app.attendly.mobile',
      buildNumber: '1',
      supportsTablet: false,
      infoPlist: {
        ...config.ios?.infoPlist,
        NSCameraUsageDescription: student
          ? 'Use the camera to take a photo for your attendance profile.'
          : 'Use the camera to take classroom attendance photos.',
        NSPhotoLibraryUsageDescription: student
          ? 'Choose a photo for your attendance profile.'
          : 'Choose classroom or enrollment photos from your library.',
      },
    },
  };
};
