const Accommodation = require('../models/accommodation');
const ErrorResponse = require('../utils/errorResponse');
const geocoder = require('../utils/geocoder');

// @desc    Get all accommodations
// @route   GET /api/accommodation
// @access  Public
exports.getAccommodations = async (req, res, next) => {
  try {
    // Copy req.query
    const reqQuery = { ...req.query };
    
    // Fields to exclude
    const removeFields = ['select', 'sort', 'page', 'limit'];
    
    // Loop over removeFields and delete them from reqQuery
    removeFields.forEach(param => delete reqQuery[param]);
    
    // Create query string
    let queryStr = JSON.stringify(reqQuery);
    
    // Create operators ($gt, $gte, etc)
    queryStr = queryStr.replace(/\b(gt|gte|lt|lte|in)\b/g, match => `$${match}`);
    
    // Finding resource
    let query = Accommodation.find(JSON.parse(queryStr)).populate('user', 'name email');
    
    // Select fields
    if (req.query.select) {
      const fields = req.query.select.split(',').join(' ');
      query = query.select(fields);
    }
    
    // Sort
    if (req.query.sort) {
      const sortBy = req.query.sort.split(',').join(' ');
      query = query.sort(sortBy);
    } else {
      query = query.sort('-createdAt');
    }
    
    // Pagination
    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 25;
    const startIndex = (page - 1) * limit;
    const endIndex = page * limit;
    const total = await Accommodation.countDocuments();
    
    query = query.skip(startIndex).limit(limit);
    
    // Executing query
    const accommodations = await query;
    
    // Pagination result
    const pagination = {};
    
    if (endIndex < total) {
      pagination.next = {
        page: page + 1,
        limit
      };
    }
    
    if (startIndex > 0) {
      pagination.prev = {
        page: page - 1,
        limit
      };
    }
    
    res.status(200).json({
      success: true,
      count: accommodations.length,
      pagination,
      data: accommodations
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Get single accommodation
// @route   GET /api/accommodation/:id
// @access  Public
exports.getAccommodation = async (req, res, next) => {
  try {
    const accommodation = await Accommodation.findById(req.params.id).populate('user', 'name email');
    
    if (!accommodation) {
      return next(
        new ErrorResponse(`Accommodation not found with id of ${req.params.id}`, 404)
      );
    }
    
    res.status(200).json({
      success: true,
      data: accommodation
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Create new accommodation
// @route   POST /api/accommodation
// @access  Private
exports.createAccommodation = async (req, res, next) => {
  try {
    // Add user to req.body
    req.body.user = req.user.id;
    
    // Check for published accommodation by same user
    const existingAccommodation = await Accommodation.findOne({ user: req.user.id });
    
    // If user is not an admin, they can only add one accommodation
    if (existingAccommodation && req.user.role !== 'admin') {
      return next(
        new ErrorResponse(
          `The user with ID ${req.user.id} has already published an accommodation`,
          400
        )
      );
    }
    
    const accommodation = await Accommodation.create(req.body);
    
    res.status(201).json({
      success: true,
      data: accommodation
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Update accommodation
// @route   PUT /api/accommodation/:id
// @access  Private
exports.updateAccommodation = async (req, res, next) => {
  try {
    let accommodation = await Accommodation.findById(req.params.id);
    
    if (!accommodation) {
      return next(
        new ErrorResponse(`Accommodation not found with id of ${req.params.id}`, 404)
      );
    }
    
    // Make sure user is accommodation owner or admin
    if (accommodation.user.toString() !== req.user.id && req.user.role !== 'admin') {
      return next(
        new ErrorResponse(
          `User ${req.user.id} is not authorized to update this accommodation`,
          401
        )
      );
    }
    
    accommodation = await Accommodation.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true
    });
    
    res.status(200).json({
      success: true,
      data: accommodation
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Delete accommodation
// @route   DELETE /api/accommodation/:id
// @access  Private
exports.deleteAccommodation = async (req, res, next) => {
  try {
    const accommodation = await Accommodation.findById(req.params.id);
    
    if (!accommodation) {
      return next(
        new ErrorResponse(`Accommodation not found with id of ${req.params.id}`, 404)
      );
    }
    
    // Make sure user is accommodation owner or admin
    if (accommodation.user.toString() !== req.user.id && req.user.role !== 'admin') {
      return next(
        new ErrorResponse(
          `User ${req.user.id} is not authorized to delete this accommodation`,
          401
        )
      );
    }
    
    await accommodation.remove();
    
    res.status(200).json({
      success: true,
      data: {}
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Get accommodations within a radius
// @route   GET /api/accommodation/radius/:zipcode/:distance
// @access  Public
exports.getAccommodationsInRadius = async (req, res, next) => {
  try {
    const { zipcode, distance } = req.params;
    
    // Get lat/lng from geocoder
    const loc = await geocoder.geocode(zipcode);
    const lat = loc[0].latitude;
    const lng = loc[0].longitude;
    
    // Calc radius using radians
    // Divide distance by radius of Earth (3,963 mi / 6,378 km)
    const radius = distance / 3963;
    
    const accommodations = await Accommodation.find({
      location: { $geoWithin: { $centerSphere: [[lng, lat], radius] } }
    });
    
    res.status(200).json({
      success: true,
      count: accommodations.length,
      data: accommodations
    });
  } catch (err) {
    next(err);
  }
};

// @desc    Upload photo for accommodation
// @route   PUT /api/accommodation/:id/photo
// @access  Private
exports.accommodationPhotoUpload = async (req, res, next) => {
  try {
    const accommodation = await Accommodation.findById(req.params.id);
    
    if (!accommodation) {
      return next(
        new ErrorResponse(`Accommodation not found with id of ${req.params.id}`, 404)
      );
    }
    
    // Make sure user is accommodation owner or admin
    if (accommodation.user.toString() !== req.user.id && req.user.role !== 'admin') {
      return next(
        new ErrorResponse(
          `User ${req.user.id} is not authorized to update this accommodation`,
          401
        )
      );
    }
    
    if (!req.files) {
      return next(new ErrorResponse(`Please upload a file`, 400));
    }
    
    const file = req.files.file;
    
    // Make sure the image is a photo
    if (!file.mimetype.startsWith('image')) {
      return next(new ErrorResponse(`Please upload an image file`, 400));
    }
    
    // Check filesize
    if (file.size > process.env.MAX_FILE_UPLOAD) {
      return next(
        new ErrorResponse(
          `Please upload an image less than ${process.env.MAX_FILE_UPLOAD}`,
          400
        )
      );
    }
    
    // Create custom filename
    file.name = `photo_${accommodation._id}${path.parse(file.name).ext}`;
    
    file.mv(`${process.env.FILE_UPLOAD_PATH}/${file.name}`, async err => {
      if (err) {
        console.error(err);
        return next(new ErrorResponse(`Problem with file upload`, 500));
      }
      
      await Accommodation.findByIdAndUpdate(req.params.id, { photo: file.name });
      
      res.status(200).json({
        success: true,
        data: file.name
      });
    });
  } catch (err) {
    next(err);
  }
};





