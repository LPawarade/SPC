const getApiServer = () => {
  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    return `http://${hostname}:5002`;
  }
  return "http://localhost:5002";
};

export default {
  apiServer: process.env.NEXT_PUBLIC_API_URL || getApiServer(),
};